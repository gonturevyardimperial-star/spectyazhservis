import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {WORKSPACE_KEY,parkWaitingOnce,workspaceRequest} from '../workspace.mjs'

const commit='a'.repeat(40),service='demo-garage'
const owner={id:'demo_owner',role:'owner'}
function plan(rev,numbers){
  const signature=createHash('sha256').update(JSON.stringify([service,numbers.slice().sort()])).digest('hex')
  return {RENDER_GIT_COMMIT:commit,RENDER_SERVICE_ID:service,WORKSPACE_PARK_WAITING_ONCE:commit+'.'+rev+'.'+signature}
}
async function fixture(){
  let current=null,count=0
  const store={
    async get(){return structuredClone(current)},
    async getWithMetadata(){return current?{etag:String(count),data:structuredClone(current)}:null},
    async setJSON(key,row,opts){
      assert.equal(key,WORKSPACE_KEY)
      if(current?opts.onlyIfMatch!==String(count):!opts.onlyIfNew)return {modified:false}
      count++
      current=JSON.parse(JSON.stringify(row))
      return {modified:true}
    }
  }
  const send=(op,record)=>workspaceRequest(store,owner,{op,record,rev:current?.rev??0,nonce:'fixture_'+count})
  await send('upsertClient',{id:'demo_client',name:'Учебный цех'})
  for(let n=1;n<=15;n++){
    const order={id:'demo_car_'+n,direction:'platforms',clientId:'demo_client',vehicle:n===15?'Машина не указана':'Учебное шасси '+n,
      status:n===14?'completed':n===13?'in_progress':'waiting_parts',price:21700+n,actualLabor:4200+n,materialsComplete:false,costsComplete:false}
    if(n===14)order.completedDate='2025-01-21'
    if(n===1)Object.assign(order,{station:'queue',stage:'Диагностика'})
    if(n===2)Object.assign(order,{station:'weld2',stage:'Установка подрамника'})
    if(n===13)order.station='paint'
    await send('upsertOrder',order)
    current.orders.at(-1).number='УЧ-'+String(n).padStart(3,'0')
  }
  current.orders.reverse()
  const scope=plan(current.rev,current.orders.filter(o=>o.status==='waiting_parts'&&o.vehicle!=='Машина не указана').map(o=>o.number))
  return {store,send,scope,get writes(){return count}}
}
test('Проверенная партия занимает места по порядку, без изменения этапов, старой очереди и остальных заказов',async()=>{
  const f=await fixture(),before=await f.store.get(),start=f.writes
  const outcome=await parkWaitingOnce(f.store,f.scope)
  const after=await f.store.get()
  assert.deepEqual(outcome,{status:'verified',moved:11,parked:12,unassigned:1,total:12,rev:before.rev+11})
  assert.equal(f.writes,start+1)
  for(const [index,o] of before.orders.entries()){
    const n=Number(o.number.slice(-3)),saved=after.orders[index]
    if(n<2||n>12)assert.deepEqual(saved,o)
    else assert.deepEqual(saved,{...o,station:'queue',queueRank:before.rev+n-1,updatedAt:after.updatedAt,updatedBy:'system-parking'})
  }
  for(const key of ['clients','scenario','materials','payments','proposals'])assert.deepEqual(after[key],before[key])
  assert.deepEqual(await parkWaitingOnce(f.store,f.scope),outcome)
  await f.send('moveOrder',{orderId:'demo_car_2',station:'weld2'})
  const edited=await f.store.get()
  await parkWaitingOnce(f.store,f.scope)
  assert.deepEqual(await f.store.get(),edited)
  assert.equal(f.writes,start+2)
})

test('Нет запуска без точного выпуска, разрешённого сервиса, состава и версии. Публичной команды нет',async()=>{
  const {store,scope}=await fixture()
  const before=await store.get()
  for(const env of [{},{WORKSPACE_PARK_WAITING_ONCE:'off'},{...scope,RENDER_GIT_COMMIT:'b'.repeat(40)}])await parkWaitingOnce(store,env)
  for(const env of [plan(before.rev,['УЧ-001']),{...scope,RENDER_SERVICE_ID:'another-site'}]){
    await assert.rejects(parkWaitingOnce(store,env),{status:409})
  }
  await assert.rejects(workspaceRequest(store,owner,{op:'parkWaitingOnce'}),{status:400})
  assert.deepEqual(await store.get(),before)
  await workspaceRequest(store,owner,{op:'moveOrder',rev:before.rev,record:{orderId:'demo_car_2',station:'paint'},nonce:'other_session'})
  const latest=await store.get()
  await assert.rejects(parkWaitingOnce(store,scope),{status:409})
  assert.deepEqual(await store.get(),latest)
})

test('Два экземпляра сервера применяют один и тот же перенос один раз',async()=>{
  const f=await fixture(),start=f.writes
  const signals=await Promise.all([parkWaitingOnce(f.store,f.scope),parkWaitingOnce(f.store,f.scope)])
  assert.equal(f.writes,start+1)
  assert.deepEqual(signals[0],signals[1])
  assert.equal(signals[0].status,'verified')
})
