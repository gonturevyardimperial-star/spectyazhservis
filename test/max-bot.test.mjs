import test from 'node:test'
import assert from 'node:assert/strict'
import {X509Certificate} from 'node:crypto'
import {EventEmitter} from 'node:events'
import https from 'node:https'
import {Readable} from 'node:stream'
import {getCACertificates,rootCertificates} from 'node:tls'
import {connectMax,maxConnection,maxUpdate} from '../max-bot.mjs'

const origin='https://crm.example.invalid'
const callback=origin+'/api/supplier-max'
const token='only-a-synthetic-token'
const bot={user_id:28008001,username:'Example_bot',is_bot:true}
const supplier={user_id:28008002,first_name:'Учебный',last_name:'Склад',is_bot:false}
const address=String(supplier.user_id)
const recipient={chat_type:'dialog',user_id:supplier.user_id}
const messageId='mid.test-example'
const text='Тест комплектности заказа'
const enabled={enabled:true,canInvite:true,botUsername:bot.username}
const events=['bot_started','message_created']
const reply='mid.example-reply'
const activity={update_type:'message_created',timestamp:Date.now(),message:{
  sender:supplier,recipient:{chat_type:'dialog',user_id:bot.user_id,chat_id:124567891},
  body:{mid:reply,text,attachments:[{type:'file',payload:{token:'unrelated-attachment'}}]},
  link:{type:'reply',message:{mid:messageId,text:'Не включать цитату'}}
}}
const webhook=(payload,secret)=>new Request(callback,{method:'POST',
  headers:{'content-type':'application/json; charset=utf-8','x-max-bot-api-secret':secret},
  body:JSON.stringify(payload)})

function fixture(t){
  let state=null,revision=0
  const key='business/max-bot/v1'
  const store={
    async get(k){assert.equal(k,key);return structuredClone(state)},
    async getWithMetadata(k){assert.equal(k,key);return state?{data:structuredClone(state),etag:String(revision)}:null},
    async setJSON(k,value,options){
      assert.equal(k,key)
      if(state?options.onlyIfMatch!==String(revision):!options.onlyIfNew)return {modified:false}
      revision++
      state=structuredClone(value)
      return {modified:true}
    }
  }
  const upstream={subscriptions:[],bot,authorizations:0}
  const calls=[]
  const send=async(url,options)=>{
    const body=options.body?JSON.parse(options.body):null
    const path=new URL(url).pathname
    calls.push({url,method:options.method,authorization:new Headers(options.headers).get('authorization'),body,
      redirect:options.redirect})
    if(path==='/me')return Response.json(upstream.bot,{status:upstream.authorizationError?401:200})
    if(path==='/subscriptions'&&options.method==='GET')return Response.json({subscriptions:upstream.subscriptions})
    if(path==='/subscriptions'&&options.method==='POST'){
      if(upstream.registrationFails)return Response.json({success:false,message:token})
      upstream.subscriptions=[{url:body.url,update_types:body.update_types}]
      upstream.secret=body.secret
      if(upstream.lostResponse)throw Error('Network failed after registration')
      return Response.json({success:true})
    }
    if(path==='/messages'&&options.method==='POST'){
      if(upstream.timeout)throw Error('Sensitive upstream information '+token)
      return Response.json(upstream.ack??{message:{sender:bot,recipient,body:{mid:messageId,text}}})
    }
    throw Error('Unexpected request')
  }
  t.mock.method(globalThis,'fetch',send)
  return {store,calls,upstream,connect:(extra={})=>connectMax(store,{origin,token,
    authorize:async()=>{upstream.authorizations++},...extra}),
    event:(payload,secret=upstream.secret)=>maxUpdate(webhook(payload,secret),store)}
}

test('Авторизация MAX, регистрация защищённого адреса и ответ без секретов',async t=>{
  const f=fixture(t)
  assert.equal((await maxConnection(f.store)).enabled,false)
  assert.equal(f.calls.length,0)
  assert.deepEqual(await f.connect(),enabled)
  assert.deepEqual(f.calls.map(row=>[row.method,row.url]),[
    ['GET','https://platform-api2.max.ru/me'],
    ['GET','https://platform-api2.max.ru/subscriptions'],
    ['POST','https://platform-api2.max.ru/subscriptions']
  ])
  assert.ok(f.calls.every(row=>row.redirect==='error'&&row.authorization===token))
  assert.deepEqual(f.calls.at(-1).body,{url:callback,update_types:events,secret:f.upstream.secret})
  assert.match(f.upstream.secret,/^[A-Za-z0-9-]{5,256}$/)
  assert.ok(f.upstream.authorizations>=2)
  const config=await maxConnection(f.store)
  assert.equal(config.self,String(bot.user_id))
  assert.equal(config.botUsername,bot.username)
  assert.ok(!JSON.stringify(config).includes(token)&&!JSON.stringify(config).includes(f.upstream.secret))
  assert.deepEqual(await f.connect(),enabled)
  assert.equal(f.calls.filter(row=>row.method==='POST').length,1)
  assert.equal((await maxConnection(f.store)).identity,config.identity)
})

test('Отклоняет неверный ключ, смену бота, чужую подписку и неподтверждённое подключение',async t=>{
  const f=fixture(t)
  await assert.rejects(f.connect({origin:'http://crm.example.invalid'}),{status:400})
  await assert.rejects(f.connect({origin:origin+':8080'}),{status:400})
  await assert.rejects(f.connect({token:token+'\r\nfoo'}),{status:400})
  await assert.rejects(f.connect({authorize:async()=>{throw Object.assign(Error(),{status:403})}}),{status:403})
  assert.equal(f.calls.length,0)
  f.upstream.authorizationError=true
  await assert.rejects(f.connect(),{status:400})
  f.upstream.authorizationError=false
  for(const url of ['https://other.example.invalid/hook',callback]){
    f.upstream.subscriptions=[{url}]
    await assert.rejects(f.connect(),{status:409})
  }
  assert.equal(f.calls.filter(row=>row.method==='POST').length,0)
  assert.equal((await maxConnection(f.store)).enabled,false)
  f.upstream.subscriptions=[]
  await f.connect()
  f.upstream.bot={...bot,user_id:bot.user_id+4}
  await assert.rejects(f.connect({token:'another-test-token'}),{status:409})
  assert.equal((await maxConnection(f.store)).self,String(bot.user_id))
})

test('Сбой регистрации разрешает явный повтор, ротация ключа сохраняет подписку того же бота',async t=>{
  const f=fixture(t)
  f.upstream.registrationFails=true
  await assert.rejects(f.connect(),{status:503,message:'rejected'})
  assert.equal((await maxConnection(f.store)).enabled,false)
  f.upstream.registrationFails=false
  f.upstream.lostResponse=true
  await assert.rejects(f.connect(),{status:503})
  assert.equal((await maxConnection(f.store)).enabled,false)
  assert.deepEqual(await f.connect(),enabled)
  const old=await maxConnection(f.store)
  const nextToken='synthetic-key-rotated'
  await f.connect({token:nextToken})
  const active=await maxConnection(f.store)
  assert.notEqual(active.identity,old.identity)
  assert.equal(f.calls.filter(row=>row.method==='POST').length,2)
  const input={op:'telegram',chat:address,text}
  await assert.rejects(old.invoke(input),{status:409})
  await active.invoke(input)
  assert.equal(f.calls.at(-1).authorization,nextToken)
})

test('Два параллельных подключения не создают повторную подписку',async t=>{
  const f=fixture(t)
  const results=await Promise.allSettled([f.connect(),f.connect()])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(results.find(x=>x.status==='rejected').reason.status,409)
  assert.equal(f.calls.filter(row=>row.method==='POST').length,1)
  assert.equal((await maxConnection(f.store)).enabled,true)
})

test('Доставка адресована только личному чату, после сбоя автоматических повторов нет',async t=>{
  const f=fixture(t)
  await f.connect()
  f.calls.length=0
  const {invoke}=await maxConnection(f.store)
  const chat={type:'private',id:address}
  assert.deepEqual(await invoke({op:'check',chat:address}),{chat})
  for(const bad of ['@PublicGroup','-1000123',String(bot.user_id),'1234&chat_id=5'])
    await assert.rejects(invoke({op:'telegram',chat:bad,text}),{status:400})
  assert.equal(f.calls.length,0)
  const send=()=>invoke({op:'telegram',chat:address,text})
  assert.deepEqual(await send(),{chat,message_id:messageId})
  assert.deepEqual(f.calls[0],{method:'POST',url:'https://platform-api2.max.ru/messages?user_id='+address,
    body:{text},authorization:token,redirect:'error'})
  for(const invalid of [{recipient:{...recipient,chat_type:'channel'}},{recipient:{...recipient,user_id:3000000}},
    {body:{mid:''}},{body:{mid:'invalid id'}},{body:{mid:messageId,text:'other'}},{sender:supplier}]){
    f.upstream.ack={message:{recipient,body:{mid:messageId},...invalid}}
    await assert.rejects(send(),{status:503})
  }
  const count=f.calls.length
  f.upstream.timeout=true
  await assert.rejects(send(),{status:503,message:'rejected'})
  assert.equal(f.calls.length,count+1)
})

test('MAX принимает секрет, привязку и ответы с подписью, исключая ботов, пересылки и группы',async t=>{
  const f=fixture(t)
  await f.connect()
  const start={update_type:'bot_started',timestamp:Date.now(),user:supplier,chat_id:125673890,
    payload:'sts_supplier_fixture-token'}
  await assert.rejects(f.event(start,'1'.repeat(64)),{status:403})
  await assert.rejects(f.event(start,''),{status:403})
  assert.deepEqual(await f.event(start),{kind:'start',chatId:address,name:'Учебный Склад',
    payload:start.payload,at:Math.floor(start.timestamp/1000)})
  const result={kind:'text',chatId:address,name:'Учебный Склад',messageId:reply,text,at:Math.floor(activity.timestamp/1000)}
  assert.deepEqual(await f.event(activity),{...result,replyId:messageId})
  assert.deepEqual(await f.event({...activity,message:{...activity.message,link:null}}),result)
  for(const patch of [{sender:bot},{sender:{...bot,is_bot:false}},{recipient:{chat_type:'chat'}},
    {recipient:{chat_type:'channel'}},{recipient:{chat_type:'dialog',user_id:30000000}},
    {link:{type:'forward'}},{body:{mid:reply,attachments:[]}}])
    assert.equal(await f.event({...activity,message:{...activity.message,...patch}}),null)
  for(const update of [{...start,user:bot},{...start,payload:'invalid value'},
    {...activity,timestamp:1},{...activity,update_type:'message_edited'}])
    assert.equal(await f.event(update),null)
  assert.equal(f.calls.length,3)
})

const rootUrl='https://gu-st.ru/content/lending/russian_trusted_root_ca_pem.crt'
const requestBody={op:'telegram',chat:address,text}
const handshake=code=>new TypeError('fetch failed',{cause:Object.assign(Error('TLS'),{code})})

test('Ошибки сети, ответа, срока и имени сертификата не вызывают повтор отправки MAX',async t=>{
  const f=fixture(t)
  await f.connect()
  const {invoke}=await maxConnection(f.store)
  const native=t.mock.method(https,'request',()=>{throw Error('Unexpected request')})
  const attempts=[]
  const failures=['ECONNRESET','ETIMEDOUT','UND_ERR_SOCKET','CERT_HAS_EXPIRED',
    'ERR_TLS_CERT_ALTNAME_INVALID','DEPTH_ZERO_SELF_SIGNED_CERT']
  for(const code of failures){
    fetch.mock.mockImplementation(async url=>{attempts.push(url);throw handshake(code)})
    await assert.rejects(invoke(requestBody),{status:503,message:'rejected'})
  }
  // Even an issuer error while reading the body is too late to try again.
  fetch.mock.mockImplementation(async url=>{
    attempts.push(url)
    return {status:200,body:(async function*(){throw handshake('UNABLE_TO_GET_ISSUER_CERT_LOCALLY')})()}
  })
  await assert.rejects(invoke(requestBody),{status:503})
  assert.deepEqual(attempts,Array(failures.length+1).fill('https://platform-api2.max.ru/messages?user_id='+address))
  assert.equal(native.mock.callCount(),0)
})

test('Сертификат другого издателя, перенаправление и размер свыше 16 КиБ отклоняются без раскрытия ключа',async t=>{
  const f=fixture(t)
  await f.connect()
  const {invoke}=await maxConnection(f.store)
  const native=t.mock.method(https,'request',()=>{throw Error('Unexpected request')})
  const downloads=[]
  const samples=[new Response(rootCertificates[0]),new Response(rootCertificates[0]+' '.repeat(16384)),
    {status:200,redirected:true,body:new Response(rootCertificates[1]).body},new Response('invalid certificate')]
  fetch.mock.mockImplementation(async(url,options)=>{
    if(url.startsWith('https://platform-api2.max.ru/'))throw handshake('UNABLE_TO_GET_ISSUER_CERT_LOCALLY')
    downloads.push({url,options})
    return samples.shift()
  })
  for(let i=0;i<4;i++)await assert.rejects(invoke(requestBody),{status:503,message:'rejected'})
  assert.equal(native.mock.callCount(),0)
  assert.equal(downloads.length,4)
  for(const {url,options} of downloads){
    assert.equal(url,rootUrl)
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.headers,undefined)
    assert.equal(options.body,undefined)
    assert.ok(!JSON.stringify(options).includes(token))
  }
})

test('Дополнительный корень действует только для API MAX и не меняет доверенные сертификаты Node',async t=>{
  // Isolate the module cache and stand in for the pinned certificate with a
  // local Node test fixture. No HTTP or TLS connection leaves the test.
  const isolated=await import('../max-bot.mjs?isolated-ca-test')
  const f=fixture(t)
  await f.connect()
  const {invoke}=await isolated.maxConnection(f.store)
  const original=getCACertificates('default')
  const expected=new X509Certificate(rootCertificates[0]).toString()
  t.mock.getter(X509Certificate.prototype,'fingerprint256',()=>
    'D2:6D:2D:02:31:B7:C3:9F:92:CC:73:85:12:BA:54:10:35:19:E4:40:5D:68:B5:BD:70:3E:97:88:CA:8E:CF:31')
  let downloads=0
  fetch.mock.mockImplementation(async url=>{
    if(url!==rootUrl)throw handshake('SELF_SIGNED_CERT_IN_CHAIN')
    downloads++
    return new Response(rootCertificates[0]+'\n'+rootCertificates[1])
  })
  const sent=[]
  const native=t.mock.method(https,'request',(options,callback)=>{
    const request=new EventEmitter()
    request.end=body=>{
      sent.push({options,body})
      const ack={message:{recipient,body:{mid:messageId,text}}}
      callback(Object.assign(Readable.from([Buffer.from(JSON.stringify(ack))]),{statusCode:200}))
    }
    return request
  })
  await invoke(requestBody)
  await invoke(requestBody)
  assert.equal(downloads,1)
  assert.equal(native.mock.callCount(),2)
  for(const {options,body} of sent){
    assert.equal(options.protocol,'https:')
    assert.equal(options.hostname,'platform-api2.max.ru')
    assert.equal(options.servername,options.hostname)
    assert.equal(options.path,'/messages?user_id='+address)
    assert.equal(options.agent,false)
    assert.equal(options.rejectUnauthorized,true)
    assert.deepEqual(options.ca,[...original,expected])
    assert.equal(options.headers.Authorization,token)
    assert.equal(body,JSON.stringify({text}))
    assert.equal(options.headers['Content-Length'],String(Buffer.byteLength(body)))
  }
  assert.deepEqual(getCACertificates('default'),original)
})
