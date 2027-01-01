import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import dns from 'node:dns/promises'
import https from 'node:https'
import {EventEmitter} from 'node:events'
import {Readable} from 'node:stream'
import {serve} from '../panel.mjs'
import {WORKSPACE_KEY,workspaceRequest} from '../workspace.mjs'

const origin='https://portal.example.invalid'
const researchKey='research/v1'
const digest=value=>createHash('sha256').update(value).digest('hex')
const clone=value=>structuredClone(value)
const supplier='https://example.org/material'
const report='Тестовая эмаль для коммерческого транспорта: фасовка 5 литров. Наличие требуется уточнить.\nИсточник: Тестовая эмаль коммерческого транспорта | '+supplier
const page='<html><head><title>Тестовая эмаль коммерческого транспорта</title></head><body><h1>Тестовая эмаль коммерческого транспорта</h1><p>Фасовка 5 литров. Тестовая карточка материала.</p></body></html>'

function memoryStore(){
 const values=new Map();let sequence=0
 const hooks={}
 return {hooks,async touch(){},
   async get(key){return clone(values.get(key)?.data??null)},
   async getWithMetadata(key){return clone(values.get(key)??null)},
   async setJSON(key,data,options={}){
     if(hooks.beforeWrite)await hooks.beforeWrite(key,data)
     const previous=values.get(key)
     if(options.onlyIfNew&&previous||options.onlyIfMatch&&previous?.etag!==options.onlyIfMatch)return {modified:false}
     values.set(key,{data:clone(data),etag:String(++sequence)});return {modified:true}
   }
 }
}
function gate(){
 let enter,release
 const entered=new Promise(resolve=>{enter=resolve})
 const wait=new Promise(resolve=>{release=resolve})
 return {entered,release,async pause(){enter();await wait}}
}
async function fixture(t,{instant=false,lookupWait=null}={}){
 const originalEnv=process.env
 const workerKey=randomBytes(32).toString('hex')
 const hook='https://hook.eu1.make.com/'+'a'.repeat(32)
 const env={...originalEnv,RESEARCH_KEY_HASH:digest(workerKey),WORKSPACE_ENABLED:'0'}
 delete env.TG_TEXT_GATEWAY;delete env.TG_VOICE_AUTH;delete env.RESEARCH_CHAT_HASH
 if(instant){env.TG_TEXT_GATEWAY=hook;env.TG_VOICE_AUTH=randomBytes(32).toString('hex')}
 process.env=env;t.after(()=>{process.env=originalEnv})
 const calls=[]
 const outbound=t.mock.method(globalThis,'fetch',async(url,options)=>{
   calls.push({url,body:JSON.parse(options.body)})
   assert.equal(url,hook,'Only the synthetic search dispatcher may run')
   assert.deepEqual(Object.keys(calls.at(-1).body).sort(),['auth','ticket'])
   return new Response('{}',{status:200})
 })
 const resolve=t.mock.method(dns,'lookup',async host=>{
   assert.equal(host,'example.org')
   if(lookupWait)await lookupWait.pause()
   return [{address:'93.184.216.34',family:4}]
 })
 const get=t.mock.method(https,'get',(options,callback)=>{
   assert.equal(options.servername,'example.org')
   const response=Readable.from([Buffer.from(page)])
   response.statusCode=200;response.headers={'content-type':'text/html; charset=utf-8'}
   queueMicrotask(()=>callback(response))
   return new EventEmitter()
 })
 t.after(()=>{
   assert.equal(outbound.mock.callCount(),calls.length)
   if(!instant)assert.equal(calls.length,0,'No message, purchase or external dispatcher may run in queued tests')
   for(const call of calls)assert.deepEqual(Object.keys(call.body).sort(),['auth','ticket'])
 })
 const store=memoryStore(),now=Math.floor(Date.now()/1000)
 const roles=['owner','manager','editor','viewer','ownerTwo']
 const users=Object.fromEntries(roles.map(role=>[role,{id:'supply_user_'+role,role:role==='ownerTwo'?'owner':role,name:'Fixture '+role}]))
 const cookies=Object.fromEntries(roles.map(role=>[role,randomBytes(32).toString('base64url')]))
 await store.setJSON('auth',{users:Object.values(users),sessions:roles.map(role=>({id:users[role].id,key:digest(cookies[role]),exp:now+600}))})
 // No actionConfig / Telegram target exists: supply only stores proposals.
 let sequence=0
 async function save(op,record){
   const state=await workspaceRequest(store,users.owner,{op:'load'})
   return workspaceRequest(store,users.owner,{op,rev:state.rev,nonce:'supply_fixture_'+(++sequence),record})
 }
 await save('upsertClient',{id:'supply_client_01',name:'PRIVATE_CLIENT_SOURCE',phone:'0000000000',email:'customer@example.invalid'})
 const order={id:'supply_order_01',direction:'paint',clientId:'supply_client_01',vehicle:'PRIVATE_VEHICLE_SOURCE',plate:'PRIVATE_PLATE_SOURCE',vin:'PRIVATE_VIN_SOURCE',workDescription:'PRIVATE_WORK_DESCRIPTION',status:'in_progress',price:123456789,estimatedLabor:0,actualLabor:0,estimatedOther:0,actualOther:0,costsComplete:true,materialsComplete:true,dueDate:null,completedDate:null,purchaseDate:null,purchasePrice:null}
 await save('upsertOrder',order)
 await save('upsertOrder',{...order,id:'supply_order_02',vehicle:'SECOND_PRIVATE_VEHICLE'})
 async function request(path,role,body,expected=200,{text=false,headers:extra={}}={}){
   const headers={origin,'x-panel':'sts','content-type':text?'text/plain':'application/json',...extra}
   if(role){headers.cookie='__Host-sts='+cookies[role];headers['x-sts-user']=users[role].id}
   const response=await serve(new Request(origin+path,{method:'POST',headers,body:text?body:JSON.stringify(body)}),{ip:'127.0.0.1'},store,{origin})
   const data=await response.json()
   assert.equal(response.status,expected,path+' '+JSON.stringify(data))
   return data
 }
 const send=(extra={},role='owner',expected=200)=>request('/api/supply',role,{op:'send',orderId:order.id,text:'Найди тестовую эмаль, фасовка 5 литров.',nonce:'supply_submission_nonce_01',...extra},expected)
 const worker=(body,expected=200)=>request('/api/research-worker',null,body,expected,{headers:{authorization:'Bearer '+workerKey}})
 const callback=(path,ticket,text,expected=200)=>request(path,null,text,expected,{text:true,headers:{authorization:'Bearer '+ticket}})
 return {store,users,save,order,request,send,worker,callback,calls,resolve,get}
}

test('Менеджер и прежний редактор не видят и не запускают заявки снабжения',async t=>{
 const f=await fixture(t,{instant:true})
 await f.send()
 const before=await f.store.get(researchKey)
 for(const role of ['manager','editor']){
   for(const body of [{op:'list'},{op:'list',orderId:f.order.id}]){
     const denied=await f.request('/api/supply',role,body,403)
     assert.doesNotMatch(JSON.stringify(denied),/эмаль|supply_order_|PRIVATE_/)
   }
   await f.send({nonce:'restricted_supply_01'},role,403)
 }
 assert.deepEqual(await f.store.get(researchKey),before)
 assert.equal(f.calls.length,1)
 assert.equal((await f.request('/api/supply','viewer',{op:'list'})).rows.length,1)
})

test('Принятая задача снабжения имеет устойчивую квитанцию и не раскрывает владельческие отчёты',async t=>{
 const f=await fixture(t)
 const first=await f.send()
 assert.deepEqual(first.accepted,{id:first.rows[0].id,orderId:f.order.id,nonce:'supply_submission_nonce_01'})
 const retry=await f.send()
 assert.deepEqual(retry.accepted,first.accepted)
 assert.equal((await f.store.get(researchKey)).rows.length,1)
 await f.send({text:'Совсем другая спецификация.'},'owner',409)
 await f.send({orderId:'supply_order_02'},'owner',409)
 await f.send({},'viewer',403)
 await f.request('/api/supply',null,{op:'list'},401)
 const queue=await f.store.get(researchKey)
 queue.rows.push({id:'private_owner_report',owner:f.users.owner.id,source:'cabinet',state:'done',result:'PRIVATE_OWNER_FINANCE',text:'PRIVATE_OWNER_PLAN'})
 await f.store.setJSON(researchKey,queue)
 const publicList=await f.request('/api/supply','owner',{op:'list'})
 assert.equal(publicList.rows.length,1)
 assert.doesNotMatch(JSON.stringify(publicList),/PRIVATE_OWNER|supplyCommit|lease|signature/)
})

test('Старая квитанция получает jobId, а действующие квитанции переживают очистку истории',async t=>{
 const f=await fixture(t),first=(await f.send()).accepted
 const previous=await f.store.get(researchKey)
 delete previous.keys[0].jobId
 previous.rows.push({...previous.rows[0],id:'ambiguous_old_receipt',state:'done'})
 await f.store.setJSON(researchKey,previous)
 await f.send({},'owner',409)
 previous.rows.pop()
 await f.store.setJSON(researchKey,previous)
 assert.deepEqual((await f.send()).accepted,first)
 const queue=await f.store.get(researchKey)
 assert.equal(queue.keys[0].jobId,first.id)
 for(let n=0;n<45;n++){
   const id='retained_fixture_job_'+n
   queue.rows.push({id,owner:f.users.owner.id,source:'cabinet',state:'done',text:'Тестовая завершённая задача '+n,agent:0})
   queue.keys.push({tag:'retained_fixture_tag_'+n,jobId:id,expires:Date.now()+60000})
 }
 await f.store.setJSON(researchKey,queue)
 await f.send({nonce:'second_submission_nonce_01',text:'Тестовая эмаль другого цвета.'})
 const retained=await f.store.get(researchKey)
 assert.ok(retained.keys.every(key=>retained.rows.some(row=>row.id===key.jobId)))
 assert.deepEqual((await f.send()).accepted,first)
})

test('Очередь сохраняет проверенные URL именно в заказ и повтор завершения не создаёт дубликат',async t=>{
 const f=await fixture(t),accepted=(await f.send()).accepted
 const {job}=await f.worker({op:'claim'})
 assert.equal(job.id,accepted.id)
 assert.match(job.prompt,/Найди тестовую эмаль/u)
 assert.doesNotMatch(job.prompt,/PRIVATE_|customer@|123456789|supply_client_01/)
 const body={op:'finish',id:job.id,lease:job.lease,result:report}
 const done=await f.worker(body)
 assert.equal(done.state,'done')
 assert.deepEqual(await f.worker(body),done)
 await f.worker({...body,result:'Иной результат, который не должен заменить исходный.'},409)
 const state=await workspaceRequest(f.store,f.users.owner,{op:'load'})
 assert.equal(state.proposals.length,1)
 assert.equal(state.proposals[0].orderId,f.order.id)
 assert.deepEqual(state.proposals[0].sources,[supplier])
 assert.equal(state.materials.length,0);assert.equal(state.payments.length,0)
 assert.equal(f.resolve.mock.callCount(),1,'Finishing again must not repeat source verification')
 assert.equal(f.get.mock.callCount(),1)
 assert.equal((await f.worker({op:'claim'})).job,null)
})

test('Instant begin и finish используют scoped ticket, сохраняют предложение и принимают безопасный повтор',async t=>{
 const f=await fixture(t,{instant:true})
 const accepted=(await f.send()).accepted
 assert.equal(f.calls.length,1)
 const ticket=f.calls[0].body.ticket
 await f.request('/api/instant-begin',null,'begin',403,{text:true})
 const begin=await f.callback('/api/instant-begin',ticket,'begin')
 assert.equal(begin.ok,true)
 assert.doesNotMatch(begin.prompt,/PRIVATE_|customer@|123456789/)
 const results=await Promise.all([
   f.callback('/api/instant-finish',ticket,report),
   f.callback('/api/instant-finish',ticket,report)
 ])
 assert.ok(results.every(row=>row.ok&&row.state==='done'))
 assert.deepEqual(await f.callback('/api/instant-finish',ticket,report),results[0])
 await f.callback('/api/instant-finish',ticket,'Другой ответ не заменит уже принятый результат.',409)
 const state=await f.store.get(WORKSPACE_KEY)
 assert.equal(state.proposals.length,1);assert.equal(state.proposals[0].jobId,accepted.id)
 assert.deepEqual(state.proposals[0].sources,[supplier])
 assert.equal(f.calls.length,1,'No Telegram delivery or purchasing call follows the search dispatch')
})

test('Отмена во время проверки источника побеждает завершение и не оставляет предложения',async t=>{
 const lookupWait=gate(),f=await fixture(t,{lookupWait})
 await f.send();const {job}=await f.worker({op:'claim'})
 const finishing=f.worker({op:'finish',id:job.id,lease:job.lease,result:report},409)
 await lookupWait.entered
 await f.request('/api/research','owner',{op:'cancel',id:job.id})
 lookupWait.release();await finishing
 assert.equal((await f.store.get(WORKSPACE_KEY)).proposals.length,0)
 assert.equal((await f.store.get(researchKey)).rows[0].state,'cancelled')
})

test('Истёкшая во время проверки аренда не может записать ответ старого исполнителя',async t=>{
 const lookupWait=gate(),f=await fixture(t,{lookupWait})
 await f.send();const {job}=await f.worker({op:'claim'})
 const finishing=f.worker({op:'finish',id:job.id,lease:job.lease,result:report},409)
 await lookupWait.entered
 const queue=await f.store.get(researchKey);queue.rows[0].until=Date.now()-1
 await f.store.setJSON(researchKey,queue)
 lookupWait.release();await finishing
 assert.equal((await f.store.get(WORKSPACE_KEY)).proposals.length,0)
 assert.equal((await f.store.get(researchKey)).rows[0].supplyCommit,undefined)
})

test('Отмена самого заказа во время поиска прекращает запись предложения',async t=>{
 const lookupWait=gate(),f=await fixture(t,{lookupWait})
 await f.send();const {job}=await f.worker({op:'claim'})
 const body={op:'finish',id:job.id,lease:job.lease,result:report}
 const finishing=f.worker(body)
 await lookupWait.entered
 await f.save('upsertOrder',{...f.order,status:'cancelled'})
 lookupWait.release()
 const result=await finishing
 assert.equal(result.state,'cancelled')
 assert.match(result.receipt,/не сохранены/u)
 assert.equal((await f.store.get(WORKSPACE_KEY)).proposals.length,0)
 assert.deepEqual(await f.worker(body),result)
 assert.equal((await f.worker({op:'claim'})).job,null)
})

test('После резервирования результата отмена не может обогнать идемпотентную запись заказа',async t=>{
 const f=await fixture(t),writing=gate()
 await f.send();const {job}=await f.worker({op:'claim'})
 let intercepted=false
 f.store.hooks.beforeWrite=async(key,data)=>{
   if(key===WORKSPACE_KEY&&data.proposals.length&&!intercepted){intercepted=true;await writing.pause()}
 }
 const finishing=f.worker({op:'finish',id:job.id,lease:job.lease,result:'Тестовый предварительный вариант эмали. Наличие требуется уточнить.'})
 await writing.entered
 await f.request('/api/research','owner',{op:'cancel',id:job.id},409)
 writing.release();assert.equal((await finishing).state,'done')
 assert.equal((await f.store.get(WORKSPACE_KEY)).proposals.length,1)
})

test('Сбой между записью предложения и квитанцией восстанавливается очередью без второй записи',async t=>{
 const f=await fixture(t)
 await f.send();const {job}=await f.worker({op:'claim'})
 let failOnce=true
 f.store.hooks.beforeWrite=async(key,data)=>{
   if(key===researchKey&&data.rows.some(row=>row.id===job.id&&row.state==='done')&&failOnce){
     failOnce=false;throw new Error('Synthetic storage interruption')
   }
 }
 const body={op:'finish',id:job.id,lease:job.lease,result:'Тестовый предварительный вариант эмали. Наличие требуется уточнить.'}
 await f.worker(body,503)
 assert.equal((await f.store.get(WORKSPACE_KEY)).proposals.length,1)
 assert.ok((await f.store.get(researchKey)).rows[0].supplyCommit)
 assert.equal((await f.worker({op:'claim'})).job,null)
 assert.equal((await f.store.get(researchKey)).rows[0].state,'done')
 assert.equal((await f.store.get(WORKSPACE_KEY)).proposals.length,1)
 assert.equal((await f.worker(body)).state,'done')
})

test('Предпросмотр записывает предложения только в базу конкретного владельца',async t=>{
 const f=await fixture(t)
 const path='/api/preview-supply'
 await f.request('/api/preview-owner','owner',{op:'load'})
 await f.request('/api/preview-owner','ownerTwo',{op:'load'})
 const body={op:'send',orderId:'demo_order_paint',text:'Тестовая эмаль для демонстрационного заказа.',nonce:'preview_submission_nonce_01'}
 await f.request(path,'manager',body,403)
 const accepted=(await f.request(path,'owner',body)).accepted
 const {job}=await f.worker({op:'claim'})
 assert.equal(job.id,accepted.id)
 await f.worker({op:'finish',id:job.id,lease:job.lease,result:'Предварительное тестовое предложение краски без покупки.'})
 assert.equal((await f.store.get(WORKSPACE_KEY)).proposals.length,0)
 const a=await f.request('/api/preview-owner','owner',{op:'load'})
 const b=await f.request('/api/preview-owner','ownerTwo',{op:'load'})
 assert.equal(a.proposals.filter(row=>row.jobId===accepted.id).length,1)
 assert.equal(b.proposals.filter(row=>row.jobId===accepted.id).length,0)
 assert.equal((await f.request('/api/supply','owner',{op:'list'})).rows.length,0)
 assert.equal((await f.request(path,'ownerTwo',{op:'list'})).rows.length,0)
 assert.equal((await f.request(path,'owner',{op:'list'})).rows.length,1)
})

test('Невалидный результат и неверная worker-авторизация не меняют заказ',async t=>{
 const f=await fixture(t)
 await f.send();const {job}=await f.worker({op:'claim'})
 await f.request('/api/research-worker',null,{op:'finish',id:job.id,lease:job.lease,result:report},403)
 await f.worker({op:'finish',id:job.id,lease:job.lease,result:'коротко'},400)
 await f.worker({op:'finish',id:job.id,lease:'wrong_fixture_lease',result:report},409)
 assert.equal((await f.store.get(WORKSPACE_KEY)).proposals.length,0)
 assert.equal(f.resolve.mock.callCount(),0)
})
