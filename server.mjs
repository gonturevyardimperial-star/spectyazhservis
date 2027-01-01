import http from 'node:http'
import {randomBytes, createHmac, createCipheriv, createDecipheriv} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {isIP} from 'node:net'
import Redis from 'ioredis'
import {serve} from './panel.mjs'
import {parkWaitingOnce} from './workspace.mjs'

const env=process.env
function key(name){
 const value=env[name]
 if(!/^[a-f0-9]{64}$/.test(value))throw Error('Missing configuration')
 return Buffer.from(value,'hex')
}
const storageKey=key('STORE_KEY'),identity=key('SITE_KEY')
const hostname=env.RENDER_EXTERNAL_HOSTNAME
if(!hostname || !/^[a-z0-9-]+[.]onrender[.]com$/.test(hostname) || !env.REDIS_URL)throw Error('Invalid settings')
const config={origin:'https://'+hostname,setupHash:key('SETUP_HASH').toString('hex'),syncHash:key('SYNC_HASH').toString('hex')}
const redis=new Redis(env.REDIS_URL,{maxRetriesPerRequest:2,connectTimeout:4000,commandTimeout:5000})
redis.on('error',()=>console.error('Storage unavailable'))
const pack=(k,data)=>{
 const iv=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',storageKey,iv)
 cipher.setAAD(Buffer.from(k))
 const bytes=Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final()])
 return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64')
}
const unpack=(k,value)=>{
 const b=Buffer.from(value,'base64')
 const cipher=createDecipheriv('aes-256-gcm',storageKey,b.subarray(0,12))
 cipher.setAuthTag(b.subarray(12,28))
 cipher.setAAD(Buffer.from(k))
 return JSON.parse(Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]).toString('utf8'))
}
const cas=`
local old=redis.call('HGET',KEYS[1],'v')
if ARGV[1]=='new' and old then return 0 end
if ARGV[1]=='match' and old~=ARGV[2] then return 0 end
redis.call('HSET',KEYS[1],'v',ARGV[3],'b',ARGV[4])
if ARGV[5]~='0' then redis.call('EXPIRE',KEYS[1],tonumber(ARGV[5])) end
return 1
`
let used=0
const store={
 async getWithMetadata(k){
   const [etag,b]=await redis.hmget('portal:'+k,'v','b')
   if(b===null&&etag===null)return null
   if(!etag||!b)throw Error('Storage unavailable')
   return {etag,data:unpack(k,b)}
 },
 async get(k){return (await this.getWithMetadata(k))?.data??null},
 async setJSON(k,v,opt={}){
   const mode=opt.onlyIfNew?'new':opt.onlyIfMatch?'match':'write'
   const updated=await redis.eval(cas,1,'portal:'+k,mode,opt.onlyIfMatch||'',randomBytes(16).toString('hex'),pack(k,v),k.startsWith('attempts/')?'320':'0')
   return {modified:updated===1}
 },
 async touch(){
   const now=Math.floor(Date.now()/1000)
   if(now-used>45){await this.setJSON('used',now);used=now}
 }
}
function end(res,status,body=''){
 res.writeHead(status,{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'})
 res.end(body)
}
const server=http.createServer(async(req,res)=>{
 try{
   if(!req.url.startsWith('/')||req.url.startsWith('//'))return end(res,400)
   const {origin,pathname,searchParams}=new URL(req.url,config.origin)
   if(origin!==config.origin)return end(res,400)
   if(pathname==='/healthz'&&req.method==='GET'){
     if(await redis.ping()!=='PONG')return end(res,503)
     const ch=searchParams.get('challenge')
     if(!ch)return end(res,200,'{"ok":true}')
     if(!/^[a-f0-9]{64}$/.test(ch))return end(res,400)
     const proof=createHmac('sha256',identity).update('portal-v1:'+ch).digest('hex')
     return end(res,200,JSON.stringify({proof}))
   }
   if((req.headers.host||'').split(':')[0]!==hostname)return end(res,404)
   if(!['POST','GET','HEAD'].includes(req.method))return end(res,405)
   const chunks=[]
   const maxBytes=['/api/manager','/api/preview-manager'].includes(pathname)?6*1024*1024:
     ['/api/sync','/api/setup'].includes(pathname)?1900000:pathname==='/api/workspace'?512000:65536
   let size=0
   if(Number(req.headers['content-length']||0)>maxBytes)return end(res,413)
   for await (const chunk of req){
     size+=chunk.length
     if(size>maxBytes)return end(res,413)
     chunks.push(chunk)
   }
   if(req.method!=='POST'&&size)return end(res,400)
   const headers=new Headers()
   for(const name of ['x-telegram-bot-api-secret-token','x-max-bot-api-secret','cookie','x-panel','x-sts-user','x-since','authorization','origin','sec-fetch-site','content-type']){
     if(req.headers[name])headers.set(name,req.headers[name])
   }
   const ip=req.headers['cf-connecting-ip']||req.headers['x-forwarded-for']?.split(',').at(-1).trim()
   const request=new Request(origin+pathname,{method:req.method,headers,body:size?Buffer.concat(chunks):undefined})
   const response=await serve(request,{ip:isIP(ip)?ip:'unknown'},store,config)
   const head=Object.fromEntries(response.headers.entries())
   let bytes=Buffer.from(await response.arrayBuffer())
   if(bytes.length>1500 && /\bgzip\b/.test(req.headers['accept-encoding']||'')){
     bytes=gzipSync(bytes)
     head['content-encoding']='gzip'
     head['vary']='Cookie, Accept-Encoding'
   }
   head['content-length']=String(bytes.length)
   res.writeHead(response.status,head)
   res.end(req.method==='HEAD'?undefined:bytes)
 }catch{if(!res.headersSent)end(res,503);else res.end()}
})
server.requestTimeout=25000
server.headersTimeout=12000
server.listen(Number(env.PORT||10000),env.BIND_ADDRESS||'0.0.0.0')
try{
 const result=await parkWaitingOnce(store,env)
 if(result)console.info('parking-migration',JSON.stringify(result))
}catch(error){
 console.error('parking-migration',error.status===409?'review-required':'verification-unavailable')
}
