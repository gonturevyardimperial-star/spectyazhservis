import test from 'node:test'
import assert from 'node:assert/strict'
import {DIRECTIONS,workspaceRequest,WORKSPACE_KEY} from '../workspace.mjs'

const owner={id:'shop_owner',role:'owner'},manager={id:'shop_manager',role:'manager'}
const editor={id:'shop_editor',role:'editor'},viewer={id:'shop_viewer',role:'viewer'}
const client={id:'shop_client',name:'Учебный автопарк'}
const order=(id,changes={})=>({id:'shop_order_'+id,direction:'platforms',clientId:client.id,
  vehicle:'Тестовый грузовик '+id,status:'draft',materialsComplete:false,costsComplete:false,...changes})
const row=(view,id)=>view.orders.find(o=>o.id==='shop_order_'+id)
function assertFree(order){
  assert.ok(order)
  assert.equal(Object.hasOwn(order,'station'),false)
  assert.equal(Object.hasOwn(order,'queueRank'),false)
}

async function workshop({empty=false}={}){
  let saved=null,version=0,sequence=0
  const store={
    async get(){return structuredClone(saved?.data??null)},
    async getWithMetadata(){return structuredClone(saved)},
    async setJSON(key,data,options){
      assert.equal(key,WORKSPACE_KEY)
      if(options.onlyIfNew?saved:saved?.etag!==options.onlyIfMatch)return {modified:false}
      saved={data:structuredClone(data),etag:String(++version)}
      return {modified:true}
    }
  }
  const send=(body,user=manager)=>workspaceRequest(store,user,body)
  const write=(body,user)=>send({rev:saved?.data.rev??0,nonce:'shop_nonce_'+(++sequence),...body},user)
  if(!empty)await write({op:'upsertClient',record:client})
  return {write,load:(user=owner)=>send({op:'load'},user),exportData:()=>send({op:'export'},owner),
    save:(id,changes,user,extra)=>write({op:'upsertOrder',record:order(id,changes),...extra},user)}
}

test('Старые заказы без назначения сохраняют прежний формат, старый клиент не стирает новые поля',async()=>{
  const f=await workshop()
  await f.save(1)
  const before=await f.exportData()
  assert.equal(before.format,'sts-workspace-v1')
  assertFree(row(before.data,1))
  assert.equal(Object.hasOwn(row(before.data,1),'stage'),false)
  await f.save(1,{station:'weld1',stage:'  Сборка рамы  '},owner)
  await f.save(1,{status:'in_progress'},editor)
  const view=await f.load(viewer)
  assert.equal(row(view,1).station,'weld1')
  assert.equal(row(view,1).stage,'Сборка рамы')
  assert.equal(view.canEdit,false)
  await assert.rejects(f.save(1,{station:'',stage:''},viewer),{status:403})
  const edited=row(await f.save(1,{station:'paint'}),1)
  assert.equal(edited.stage,'Сборка рамы')
  assert.equal(edited.direction,'platforms')
  await f.save(1,{station:'',stage:'   '})
  const cleared=row((await f.exportData()).data,1)
  assertFree(cleared)
  assert.deepEqual(Object.keys(cleared),Object.keys(row(before.data,1)))
})

test('Общие участки принимают несколько заказов, этап однострочный, ранг назначает только сервер',async()=>{
  const f=await workshop()
  for(const station of [...DIRECTIONS.map(d=>d.id),'welding']){
    for(const id of [1,2])assert.equal(row(await f.save(id,{station}),id).station,station)
  }
  const stage='Э'.repeat(80)
  assert.equal(row(await f.save(1,{stage}),1).stage,stage)
  const rev=(await f.load()).rev
  for(const station of [null,4,{},'site','weld0','weld5','weld1 ','queueRank']){
    await assert.rejects(f.save(1,{station}),{status:400})
  }
  for(const stage of [null,42,'Э'.repeat(81),'а\nб','а\rб','а\u2028б','а\u2029б','а\u0085б','а\0б']){
    await assert.rejects(f.save(1,{stage}),{status:400})
  }
  await assert.rejects(f.save(1,{station:'queue',queueRank:1},owner),{status:400})
  assert.equal((await f.load()).rev,rev)
})

test('Каждый сварочный пост занят до закрытия, включая черновики, ожидание деталей и готовые заказы',async()=>{
  const f=await workshop()
  for(const [i,status] of ['draft','in_progress','waiting_parts','ready'].entries()){
    const station='weld'+(i+1)
    await f.save(i,{station,status})
    await f.save(i,{station,status,stage:'Проверка'})
    await assert.rejects(f.save(10,{station},owner),{status:409})
  }
  const before=await f.load()
  await assert.rejects(f.save(0,{station:'weld2'}),{status:409})
  assert.deepEqual((await f.load()).orders,before.orders)
  await f.save(0,{status:'completed',completedDate:'2026-03-01'})
  await f.save(1,{status:'cancelled',station:'weld2'})
  await f.save(4,{station:'weld1'})
  await f.save(5,{station:'weld2'})
  for(const id of [0,1]){
    assertFree(row(await f.load(),id))
    assertFree(row(await f.save(id,{status:'in_progress'}),id))
  }
})

test('Одновременное назначение на пост сохраняет ровно один заказ, устаревший запрос не меняет очередь',async()=>{
  const f=await workshop()
  const {rev}=await f.load()
  const results=await Promise.allSettled([manager,owner].map((actor,i)=>f.save(i,{station:'weld3'},actor,{rev})))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409)
  await assert.rejects(f.save(3,{station:'queue'},manager,{rev}),{status:409})
  const view=await f.load()
  assert.equal(view.orders.length,1)
  assert.equal(view.orders[0].station,'weld3')
  assert.equal(view.rev,rev+1)
})

test('Порядок очереди устойчив к повторам и правкам, повторный вход ставит заказ в конец',async()=>{
  const f=await workshop()
  const request={rev:(await f.load()).rev,nonce:'shop_replay'}
  const first=await f.save(1,{station:'queue'},manager,request)
  assert.equal(row(first,1).queueRank,first.rev)
  const second=await f.save(2,{station:'queue'},owner)
  const replay=await f.save(1,{station:'queue'},manager,request)
  assert.equal(replay.rev,second.rev)
  assert.equal(row(replay,1).queueRank,first.rev)
  assert.equal(row(await f.save(1,{stage:'Ждём кузов'}),1).queueRank,first.rev)
  assert.equal(row(await f.save(1,{station:'queue',status:'ready'}),1).queueRank,first.rev)
  await assert.rejects(f.save(2,{station:'queue',queueRank:first.rev}),{status:400})
  assert.equal(Object.hasOwn(row(await f.save(1,{station:'weld4'}),1),'queueRank'),false)
  const reentered=await f.save(1,{station:'queue'})
  assert.ok(row(reentered,1).queueRank>row(reentered,2).queueRank)
  assert.equal(row(reentered,2).queueRank,second.rev)
  assertFree(row(await f.save(1,{status:'completed',completedDate:'2026-03-02',station:'queue'}),1))
  assertFree(row(await f.save(2,{status:'cancelled'}),2))
  for(const id of [1,2])assertFree(row(await f.save(id),id))
})

test('Старый импорт не может внедрить этап, занять пост или определить порядок очереди',async()=>{
  const f=await workshop({empty:true})
  const base=order(1,{number:'УЧ-1',openingPaid:0,reviewNotes:[],actualLabor:null,actualOther:null,
    source:{sheetId:1,row:2,originalStatus:'',startedDate:null,completedDate:null,estimatedTotal:null,
      remaining:0,quantity:null,notes:[]}})
  const importOrder=extra=>f.write({op:'importLegacy',payload:{format:'sts-legacy-import-v1',source:{},
    clients:[client],orders:[{...base,...extra}],materials:[],totals:{price:0,openingPaid:0,estimatedCost:0,remainder:0}}},owner)
  for(const extra of [{station:'weld1'},{station:'queue'},{queueRank:7},{stage:'Сборка'}]){
    await assert.rejects(importOrder(extra),{status:400})
  }
  const imported=await importOrder({})
  assertFree(row(imported,1))
  assert.equal(imported.rev,1)
  const edited=row(await f.save(1,{station:'queue'}),1)
  assert.equal(edited.queueRank,2)
  assert.equal(edited.number,'УЧ-1')
})
