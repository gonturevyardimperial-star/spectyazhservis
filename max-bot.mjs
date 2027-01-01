import {randomBytes,timingSafeEqual,X509Certificate} from 'node:crypto'
import https from 'node:https'
import {getCACertificates} from 'node:tls'

// MAX Bot API: https://dev.max.ru/docs-api/methods/POST/subscriptions/
// The service encrypts every store entry. Keep credentials outside the CRM
// snapshot, supplier directory, message history and all public responses.
const key='business/max-bot/v1'
const host='platform-api2.max.ru'
const rootUrl='https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt'
const rootPin='D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31'
let rootPromise
const events=['bot_started','message_created']
const now=()=>Math.floor(Date.now()/1000)
const fail=(status=400)=>{throw Object.assign(new Error('rejected'),{status})}
const check=(condition,status)=>{if(!condition)fail(status)}
const isUserId=id=>(typeof id==='string'||Number.isSafeInteger(id))&&/^[1-9][0-9]{0,15}$/.test(id)&&Number.isSafeInteger(Number(id))
const isMid=id=>typeof id==='string'&&/^[^\s\p{Cc}\p{Cf}]{1,256}$/u.test(id)
const isUsername=name=>typeof name==='string'&&/^[A-Za-z0-9_]{3,64}$/.test(name)
const isToken=value=>typeof value==='string'&&/^[!-~]{8,1024}$/.test(value)
const isText=value=>typeof value==='string'&&value.length<=4000&&!!value.trim()

async function readLimited(body,remaining){
  const chunks=[]
  for await(const part of body){
    remaining-=part.byteLength
    check(remaining>=0,503)
    chunks.push(part)
  }
  return Buffer.concat(chunks)
}
async function fetchRoot(){
  // This public download always uses the normal trust store, with no bot headers.
  const response=await fetch(rootUrl,{redirect:'error',cache:'no-store',credentials:'omit',
    signal:AbortSignal.timeout(6000)})
  check(response.status===200&&!response.redirected&&response.body,503)
  const cert=new X509Certificate(await readLimited(response.body,16384))
  check(cert.ca&&cert.fingerprint256===rootPin,503)
  // Canonicalize just the checked certificate. Never trust a second PEM block.
  return cert.toString()
}
async function withMaxRoot(path,options){
  rootPromise??=fetchRoot().catch(error=>{rootPromise=undefined;throw error})
  const pem=await rootPromise
  const headers={...options.headers}
  if(options.body)headers['Content-Length']=String(Buffer.byteLength(options.body))
  return new Promise((resolve,reject)=>{
    // A one-off connection to the hard-coded host. No redirects, global CA
    // changes or shared sockets with the ordinary HTTPS client.
    const request=https.request({protocol:'https:',hostname:host,servername:host,port:443,path,
      method:options.method,headers,agent:false,rejectUnauthorized:true,
      ca:[...getCACertificates('default'),pem],signal:AbortSignal.timeout(12000)},response=>{
      if(response.statusCode!==200)response.destroy()
      resolve({status:response.statusCode,body:response})
    })
    request.once('error',reject)
    request.end(options.body)
  })
}
async function api(token,path,body){
  let response
  const options={method:body?'POST':'GET',headers:{Authorization:token,...(body?{'Content-Type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined,redirect:'error',cache:'no-store',
    credentials:'omit',signal:AbortSignal.timeout(12000)}
  try{
    response=await fetch('https://'+host+path,options)
  }catch(error){
    // Only these issuer failures occur during the handshake, before HTTP data
    // was sent. Never resend after an ambiguous failure, including timeouts.
    if(!(error instanceof TypeError)||!['UNABLE_TO_GET_ISSUER_CERT_LOCALLY','SELF_SIGNED_CERT_IN_CHAIN']
      .includes(error.cause?.code))fail(503)
    try{response=await withMaxRoot(path,options)}catch{fail(503)}
  }
  if(response.status===401||response.status===403)fail(400)
  if(response.status===429)fail(429)
  check(response.status===200&&!response.redirected&&response.body,503)
  // Never propagate provider error text, access tokens or HTTP headers.
  try{
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await readLimited(response.body,131072)))
  }catch{fail(503)}
}
async function save(store,previous,data){
  const result=await store.setJSON(key,data,previous?{onlyIfMatch:previous.etag}:{onlyIfNew:true})
  check(result.modified,409)
}
async function finish(store,reservation,enabled){
  const latest=await store.getWithMetadata(key)
  check(latest?.data?.identity===reservation.identity,409)
  await save(store,latest,{...reservation,enabled,leaseUntil:0})
}
function hookUrl(origin){
  let site
  try{site=new URL(origin)}catch{fail()}
  check(site.origin===origin&&site.protocol==='https:'&&!site.port)
  return site.origin+'/api/supplier-max'
}

export async function connectMax(store,{token,origin,authorize}){
  check(isToken(token)&&typeof authorize==='function')
  const url=hookUrl(origin)
  await authorize()
  const me=await api(token,'/me')
  check(me?.is_bot===true&&isUserId(me.user_id)&&isUsername(me.username))
  const self=String(me.user_id),botUsername=me.username
  const previous=await store.getWithMetadata(key)
  const old=previous?.data
  // A different bot would invalidate the identities pinned in the directory.
  check(!previous||old?.self===self&&old.url===url&&old.leaseUntil<=now(),409)
  const result=await api(token,'/subscriptions')
  check(Array.isArray(result?.subscriptions),503)
  const rows=result.subscriptions
  // Even an identical URL is not ours without a prior local reservation.
  check(!rows.length||rows.length===1&&old&&rows[0]?.url===url,409)
  const types=rows[0]?.update_types
  check(types==null||Array.isArray(types),503)
  const registered=rows.length===1&&(types==null||events.every(event=>types.includes(event)))
  const publicStatus={enabled:true,canInvite:true,botUsername}
  await authorize()
  if(registered&&old.enabled&&old.token===token&&old.botUsername===botUsername)return publicStatus
  // Reserve the secret before registering, so an interrupted request can be
  // retried explicitly with the same bot. No network calls run inside a CAS retry.
  const config={self,botUsername,token,url,secret:registered?old.secret:randomBytes(32).toString('hex'),
    identity:randomBytes(24).toString('hex'),enabled:registered,leaseUntil:registered?0:now()+45}
  await save(store,previous,config)
  if(!registered){
    try{
      await authorize()
      const ack=await api(token,'/subscriptions',{url,update_types:events,secret:config.secret})
      check(ack?.success===true,503)
    }catch(error){
      await finish(store,config,false)
      throw error
    }
    await finish(store,config,true)
  }
  return publicStatus
}

export async function maxConnection(store){
  const config=await store.get(key)
  if(config?.enabled!==true)return {enabled:false,canInvite:false,botUsername:'',self:null,
    identity:null,invoke:async()=>fail(503)}
  const {botUsername,self,identity}=config
  const invoke=async({op,chat,text})=>{
    check(op==='check'||op==='telegram')
    check(isUserId(chat)&&String(chat)!==self)
    const id=String(chat),target={type:'private',id}
    // MAX has no general lookup of a private recipient. Only IDs paired by
    // bot_started and confirmed in the owner's directory are used by callers.
    if(op==='check')return {chat:target}
    check(isText(text))
    const current=await store.get(key)
    check(current?.enabled===true&&current.identity===identity,409)
    const ack=await api(config.token,'/messages?user_id='+id,{text})
    const message=ack?.message,recipient=message?.recipient
    check(recipient?.chat_type==='dialog'&&isUserId(recipient.user_id)&&String(recipient.user_id)===id&&
      isMid(message.body?.mid),503)
    if(message.sender)check(message.sender.is_bot===true&&isUserId(message.sender.user_id)&&
      String(message.sender.user_id)===self,503)
    if(message.body.text!=null)check(message.body.text===text,503)
    return {chat:target,message_id:message.body.mid}
  }
  return {enabled:true,canInvite:true,botUsername,self,identity,invoke}
}

export async function maxUpdate(req,store){
  check(req.method==='POST',405)
  const secret=req.headers.get('x-max-bot-api-secret')
  check(secret&&/^[a-f0-9]{64}$/.test(secret),403)
  const config=await store.get(key)
  check(config?.enabled===true&&/^[a-f0-9]{64}$/.test(config.secret)&&
    timingSafeEqual(Buffer.from(secret),Buffer.from(config.secret)),403)
  check(/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))
  check(Number(req.headers.get('content-length')||0)<=65536,413)
  const raw=await req.arrayBuffer()
  check(raw.byteLength<=65536,413)
  let update
  try{update=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw))}catch{fail()}
  if(!Number.isSafeInteger(update?.timestamp)||update.is_channel===true)return null
  const at=Math.floor(update.timestamp/1000)
  if(at<now()-86400||at>now()+120)return null
  const start=update.update_type==='bot_started'
  if(!start&&update.update_type!=='message_created')return null
  const message=update.message,user=start?update.user:message?.sender
  if(user?.is_bot!==false||!isUserId(user.user_id)||String(user.user_id)===config.self)return null
  const chatId=String(user.user_id)
  const name=[user.first_name,user.last_name].filter(x=>typeof x==='string').join(' ')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu,' ').trim().slice(0,160)
  if(start){
    if(typeof update.payload!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(update.payload))return null
    return {kind:'start',chatId,name,payload:update.payload,at}
  }
  const {recipient,body,link}=message
  if(recipient?.chat_type!=='dialog'||recipient.user_id!=null&&
    (!isUserId(recipient.user_id)||String(recipient.user_id)!==config.self)||
    !isMid(body?.mid)||!isText(body.text))return null
  // Never quote or import forwarded content, attachment tokens or URLs.
  if(link&&(link.type!=='reply'||!isMid(link.message?.mid)))return null
  return {kind:'text',chatId,name,messageId:body.mid,text:body.text,at,...(link?{replyId:link.message.mid}:{})}
}
