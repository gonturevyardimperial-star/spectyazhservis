import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {startWorkspaceSync,requestWorkspaceSync} from '../workspace-sync-runner.mjs'
import {serve} from '../panel.mjs'

const origin='https://portal.example.invalid'
const gateway='https://hook.eu1.make.com/'+'a'.repeat(32)
const spreadsheetId='synthetic_spreadsheet'
const digest=value=>createHash('sha256').update(value).digest('hex')

function clock(t){
 let current=Date.now(),sequence=0
 const tasks=new Map()
 t.mock.method(Date,'now',()=>current)
 t.mock.method(globalThis,'setTimeout',(callback,delay=0,...args)=>{
   const timer={id:++sequence,unref(){return this}}
   tasks.set(timer,{at:current+Math.max(0,Number(delay)||0),callback:()=>callback(...args)})
   return timer
 })
 t.mock.method(globalThis,'clearTimeout',timer=>tasks.delete(timer))
 return {
   get now(){return current},
   pending:()=>[...tasks].map(([timer,task])=>({id:timer.id,delay:task.at-current})),
   async advance(milliseconds){
     const end=current+milliseconds
     for(let step=0;;step++){
       const next=[...tasks].sort((a,b)=>a[1].at-b[1].at).find(([,task])=>task.at<=end)
       if(!next)break
       assert.ok(step<100,'A timer must not spin indefinitely without clock progress')
       const [timer,task]=next;tasks.delete(timer);current=task.at;await task.callback()
     }
     current=end
   }
 }
}
function memoryStore(){
 const values=new Map();let sequence=0
 return {async touch(){},
   async get(key){return structuredClone(values.get(key)?.data??null)},
   async getWithMetadata(key){return structuredClone(values.get(key)??null)},
   async setJSON(key,data,options={}){
     const previous=values.get(key)
     if(options.onlyIfNew&&previous||options.onlyIfMatch&&previous?.etag!==options.onlyIfMatch)return {modified:false}
     values.set(key,{data:structuredClone(data),etag:String(++sequence)});return {modified:true}
   }
 }
}
async function fixture(t){
 const timer=clock(t),store=memoryStore(),before=process.env
 process.env={...before,WORKSPACE_SHEETS_GATEWAY:gateway,
   WORKSPACE_SHEETS_AUTH:'synthetic-only-authorization-1234567890',WORKSPACE_SHEETS_ID:spreadsheetId}
 t.after(()=>{process.env=before})
 const users={owner:{id:'runner_owner',name:'Fixture owner',role:'owner'},manager:{id:'runner_manager',name:'Fixture manager',role:'manager'}}
 const cookies=Object.fromEntries(Object.keys(users).map(role=>[role,randomBytes(32).toString('base64url')]))
 await store.setJSON('auth',{users:Object.values(users),sessions:Object.keys(users).map(role=>({id:users[role].id,key:digest(cookies[role]),exp:Math.floor(timer.now/1000)+3600}))})
 async function request(path,role,body,expected=200){
   const response=await serve(new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','x-panel':'sts','x-sts-user':users[role].id,cookie:'__Host-sts='+cookies[role]},body:JSON.stringify(body)}),{ip:'127.0.0.1'},store,{origin})
   const data=await response.json();assert.equal(response.status,expected,JSON.stringify(data));return data
 }
 return {timer,store,request}
}

test('Unregistered test stores and preview routes do not start a spreadsheet runner',async t=>{
 const f=await fixture(t)
 const network=t.mock.method(globalThis,'fetch',async()=>{throw new Error('No external call is allowed')})
 for(let n=0;n<10;n++)requestWorkspaceSync(f.store)
 const live=await f.request('/api/workspace','manager',{op:'load'})
 await f.request('/api/workspace','manager',{op:'upsertClient',rev:live.rev,nonce:'unregistered_write_nonce',record:{id:'unregistered_client',name:'Вымышленный клиент'}})
 const staff=await f.request('/api/manager','manager',{op:'load'})
 assert.equal(staff.rev,live.rev+1)
 await f.request('/api/manager','manager',{op:'upsertClient',rev:staff.rev,nonce:'manager_write_nonce',record:{id:'unregistered_client',name:'Уточнённый клиент'}})
 const preview=await f.request('/api/preview-owner','owner',{op:'load'})
 await f.request('/api/preview-owner','owner',{op:'upsertClient',rev:preview.rev,nonce:'preview_write_nonce',record:{id:'preview_new_client',name:'Тестовый клиент'}})
 await f.timer.advance(180000)
 assert.equal(network.mock.callCount(),0)
 assert.deepEqual(f.timer.pending(),[])
})

test('Workspace loads and repeated wake calls cannot bypass exponential error backoff',async t=>{
 const f=await fixture(t)
 const network=t.mock.method(globalThis,'fetch',async()=>new Response('Accepted',{status:202}))
 const stop=startWorkspaceSync(f.store);t.after(stop)
 assert.equal(startWorkspaceSync(f.store),stop,'Registering the same store does not add another runner')
 await f.timer.advance(0)
 assert.equal(network.mock.callCount(),1)
 assert.deepEqual(f.timer.pending().map(x=>x.delay),[60000])
 for(let n=0;n<5;n++){
   await f.request('/api/workspace','manager',{op:'load'})
   requestWorkspaceSync(f.store)
   await f.timer.advance(0)
 }
 assert.equal(network.mock.callCount(),1)
 assert.deepEqual(f.timer.pending().map(x=>x.delay),[60000])
 await f.timer.advance(59999);assert.equal(network.mock.callCount(),1)
 await f.timer.advance(1);assert.equal(network.mock.callCount(),2)
 for(let n=0;n<5;n++)requestWorkspaceSync(f.store)
 await f.timer.advance(0)
 assert.equal(network.mock.callCount(),2)
 assert.deepEqual(f.timer.pending().map(x=>x.delay),[120000])
})

test('Preview edits do not wake a registered production runner or touch its retry timer',async t=>{
 const f=await fixture(t)
 const network=t.mock.method(globalThis,'fetch',async()=>new Response('Accepted',{status:202}))
 const stop=startWorkspaceSync(f.store);t.after(stop)
 await f.timer.advance(0)
 const timerBefore=f.timer.pending()
 const preview=await f.request('/api/preview-manager','owner',{op:'load'})
 await f.request('/api/preview-manager','owner',{op:'upsertClient',rev:preview.rev,nonce:'isolated_preview_nonce',record:{id:'isolated_preview_client',name:'Тестовый клиент'}})
 assert.deepEqual(f.timer.pending(),timerBefore)
 await f.timer.advance(0)
 assert.equal(network.mock.callCount(),1)
})

test('A wake during successful synchronization drains once and then becomes idle',async t=>{
 const f=await fixture(t)
 const network=t.mock.method(globalThis,'fetch',async(url,options)=>{
   assert.equal(url,gateway)
   requestWorkspaceSync(f.store)
   const projection=JSON.parse(JSON.parse(options.body).payload)
   return new Response(JSON.stringify({spreadsheetId,responses:projection.data.map(row=>({updatedRange:row.range,updatedData:{range:row.range,majorDimension:'ROWS',values:row.values}}))}),{status:200})
 })
 const stop=startWorkspaceSync(f.store);t.after(stop)
 await f.timer.advance(0)
 assert.equal(network.mock.callCount(),1)
 assert.deepEqual(f.timer.pending().map(x=>x.delay),[60000])
 await f.timer.advance(180000)
 assert.equal(network.mock.callCount(),1,'An acknowledged unchanged revision is never resubmitted')
})

test('Without integration configuration periodic ticks never call a gateway; stop removes the timer',async t=>{
 const f=await fixture(t)
 delete process.env.WORKSPACE_SHEETS_ID
 const network=t.mock.method(globalThis,'fetch',async()=>{throw new Error('Unconfigured runner must not call network')})
 const stop=startWorkspaceSync(f.store);t.after(stop)
 await f.timer.advance(180000)
 assert.equal(network.mock.callCount(),0)
 assert.deepEqual(f.timer.pending().map(x=>x.delay),[60000])
 stop();requestWorkspaceSync(f.store)
 await f.timer.advance(180000)
 assert.deepEqual(f.timer.pending(),[])
 assert.equal(network.mock.callCount(),0)
})

test('CRM recalculates saved orders, materials and reports locally even with previous gateway settings',async t=>{
 const f=await fixture(t)
 const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('Network disabled')})
 const post=body=>f.request('/api/workspace','owner',body)
 let view=await post({op:'load'})
 const save=async(op,record)=>{
   view=await post({op,record,rev:view.rev,nonce:'local_only_'+view.rev})
   assert.equal(view.integration,undefined)
 }
 const clientId='fixture_local_client',orderId='fixture_local_order'
 await save('upsertClient',{id:clientId,name:'Учебный заказчик'})
 const order={id:orderId,clientId,direction:'platforms',vehicle:'Учебное шасси',
   status:'completed',completedDate:'2030-05-10',price:340000,estimatedLabor:10000,actualLabor:8000,
   estimatedOther:2000,actualOther:1000,materialsComplete:true,costsComplete:true}
 await save('upsertOrder',order)
 const material={id:'fixture_local_item',orderId,name:'Профиль',unit:'м',status:'received',
   quantity:3,unitPrice:2600,estimatedQuantity:2,estimatedUnitPrice:3000}
 await save('upsertMaterial',material)
 assert.equal(view.summary.costing[0].estimated.total,18000)
 assert.equal(view.summary.costing[0].actual.total,16800)
 await save('upsertMaterial',{...material,unitPrice:2900})
 await save('upsertOrder',{...order,estimatedLabor:12500})
 const saved=await post({op:'load',month:'2030-05'})
 assert.equal(saved.summary.costing[0].estimated.total,20500)
 assert.equal(saved.summary.costing[0].actual.total,17700)
 assert.equal(saved.summary.actual.cost,17700)
 assert.equal(saved.summary.actual.grossProfit,322300)
 await f.request('/api/workspace-sync','owner',{op:'sync'},403)
 const backup=await post({op:'export'})
 assert.equal(backup.data.materials[0].unitPrice,2900)
 await f.timer.advance(180000)
 assert.equal(network.mock.callCount(),0)
 assert.deepEqual(f.timer.pending(),[])
})
