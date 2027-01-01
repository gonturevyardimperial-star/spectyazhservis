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
  const send=(body,user=owner)=>workspaceRequest(store,user,body)
  const write=(body,user)=>send({rev:saved?.data.rev??0,nonce:'shop_nonce_'+(++sequence),...body},user)
  if(!empty)await write({op:'upsertClient',record:client})
  return {write,load:(user=owner)=>send({op:'load'},user),exportData:()=>send({op:'export'},owner),
    move:(id,station,user,extra)=>write({op:'moveOrder',record:{orderId:'shop_order_'+id,station},...extra},user),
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
  const {materialsComplete,costsComplete,...edit}=order(1,{status:'in_progress'})
  const editedByStaff=await f.write({op:'upsertOrder',record:edit},editor)
  assert.equal(row(editedByStaff,1).status,'in_progress')
  assertFree(row(editedByStaff,1))
  await assert.rejects(f.write({op:'upsertOrder',record:{...edit,station:'weld2'}},editor),{status:403})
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
  const results=await Promise.allSettled([0,1].map(i=>f.save(i,{station:'weld3'},owner,{rev})))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409)
  await assert.rejects(f.save(3,{station:'queue'},owner,{rev}),{status:409})
  const view=await f.load()
  assert.equal(view.orders.length,1)
  assert.equal(view.orders[0].station,'weld3')
  assert.equal(view.rev,rev+1)
})

test('Порядок очереди устойчив к повторам и правкам, повторный вход ставит заказ в конец',async()=>{
  const f=await workshop()
  const request={rev:(await f.load()).rev,nonce:'shop_replay'}
  const first=await f.save(1,{station:'queue'},owner,request)
  assert.equal(row(first,1).queueRank,first.rev)
  const second=await f.save(2,{station:'queue'},owner)
  const replay=await f.save(1,{station:'queue'},owner,request)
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

test('Перемещение меняет участок и этап, сохраняя статус, направление, номер, суммы и закрытую сверку владельца',async()=>{
  const f=await workshop({empty:true})
  const imported=order(1,{number:'УЧ-72',reviewNotes:['Сверить акт'],openingPaid:15000,price:250000,
    status:'waiting_parts',actualLabor:null,actualOther:null,workDescription:'Учебный монтаж',
    source:{sheetId:1,row:2,originalStatus:'Ожидает детали',startedDate:'2026-03-01',completedDate:null,
      estimatedTotal:null,remaining:235000,quantity:1,notes:[]}})
  await f.write({op:'importLegacy',payload:{format:'sts-legacy-import-v1',source:{},clients:[client],
    orders:[imported],materials:[],totals:{price:250000,openingPaid:15000,estimatedCost:0,remainder:235000}}},owner)
  const before=await f.write({op:'reviewCosts',record:{orderId:imported.id,materialsComplete:true,
    noMaterials:true,confirm:true,items:[{kind:'labor',name:'Монтаж',amount:15000},{kind:'other',name:'Доставка',amount:5000}]}},owner)
  await assert.rejects(f.move(1,'pneuma',manager),{status:403})
  await f.move(1,'pneuma',owner)
  const result=await f.load(viewer)
  assert.equal(row(result,1).hasCostReview,true)
  assert.equal(Object.hasOwn(row(result,1),'costReview'),false)
  const staff=row(await f.load(manager),1)
  assert.equal(staff.stage,'Монтаж пневмоподвески')
  assertFree(staff)
  for(const key of ['hasCostReview','costReview','price','openingPaid','reviewNotes'])
    assert.equal(Object.hasOwn(staff,key),false)
  const after=await f.load(owner)
  assert.equal(after.rev,before.rev+1)
  assert.deepEqual(after.orders,[{...row(before,1),station:'pneuma',stage:'Монтаж пневмоподвески',
    updatedAt:after.updatedAt,updatedBy:owner.id}])
  assert.deepEqual(after.summary,before.summary)
})

test('Для каждого разрешённого назначения сервер задаёт этап и снимает прежний номер очереди',async()=>{
  const f=await workshop()
  await f.save(1,{station:'welding',stage:'Осмотр',status:'ready'})
  for(const [station,stage] of Object.entries({
    queue:'В очереди на сварку',weld1:'Сварка',weld2:'Сварка',weld3:'Сварка',weld4:'Сварка',
    platforms:'Сборка платформы',paint:'Покраска',pneuma:'Монтаж пневмоподвески',
    electrics:'Электромонтаж',towing:'Эвакуация',resale:'Подготовка к продаже'
  })){
    const view=await f.move(1,station,owner)
    const moved=row(view,1)
    assert.equal(moved.station,station)
    assert.equal(moved.stage,stage)
    assert.equal(moved.status,'ready')
    if(station==='queue')assert.equal(moved.queueRank,view.rev)
    else assert.equal(Object.hasOwn(moved,'queueRank'),false)
    await assert.rejects(f.move(1,station),{status:409})
  }
})

test('Перемещение отклоняет подмену полей, неизвестные цели, закрытые заказы и запись сотрудников',async()=>{
  const f=await workshop()
  await f.save(1,{station:'paint',stage:'Нанесение лака'})
  await f.save(2,{status:'completed',completedDate:'2026-03-04'})
  await f.save(3,{status:'cancelled'})
  const before=await f.exportData()
  await assert.rejects(f.move(1,'paint'),{status:409})
  for(const id of [2,3])await assert.rejects(f.move(id,'weld1'),{status:409})
  await assert.rejects(f.move(4,'weld1'),{status:404})
  for(const user of [viewer,editor,manager])await assert.rejects(f.move(1,'weld1',user),{status:403})
  for(const station of ['','welding','weld5','site','constructor',null,42,['paint']]){
    await assert.rejects(f.move(1,station),{status:400})
  }
  for(const extra of [{stage:'Новый этап'},{price:0},{queueRank:1},{status:'ready'},{orderId:'x'},{direction:'paint'}]){
    await assert.rejects(f.write({op:'moveOrder',record:{orderId:'shop_order_1',station:'queue',...extra}},owner),{status:400})
  }
  await assert.rejects(f.move(1,'queue',owner,{nonce:''}),{status:400})
  await assert.rejects(f.move(1,'queue',owner,{rev:null}),{status:400})
  assert.deepEqual((await f.exportData()).data,before.data)
})

test('Один пост получает только один заказ, проигравший конфликт остаётся на своём месте в очереди',async()=>{
  const f=await workshop()
  await f.save(1,{station:'queue'})
  await f.save(2)
  const before=await f.move(2,'queue',owner)
  const results=await Promise.allSettled([1,2].map(id=>f.move(id,'weld3',owner,{rev:before.rev})))
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  const failed=results.findIndex(r=>r.status==='rejected')
  assert.equal(results[failed].reason.status,409)
  const remaining=failed+1,placed=3-remaining
  await assert.rejects(f.move(remaining,'weld3'),{status:409})
  await assert.rejects(f.move(remaining,'paint',owner,{rev:before.rev}),{status:409})
  const current=await f.load()
  assert.equal(current.rev,before.rev+1)
  assert.deepEqual(row(current,remaining),row(before,remaining))
  assert.equal(row(current,placed).station,'weld3')
  const next=await f.move(placed,'queue')
  assert.ok(row(next,placed).queueRank>row(next,remaining).queueRank)
  assert.equal(row(await f.move(remaining,'weld3'),remaining).station,'weld3')
})

test('Повтор перемещения с тем же nonce не дублирует запись и не отменяет более поздний переход',async()=>{
  const f=await workshop()
  const {rev}=await f.save(1)
  const request={rev,nonce:'shop_move_nonce'}
  const enqueue=()=>f.move(1,'queue',owner,request)
  const [a,b]=await Promise.all([enqueue(),enqueue()])
  assert.equal(a.rev,rev+1)
  assert.equal(b.rev,a.rev)
  assert.equal(row(b,1).queueRank,a.rev)
  await assert.rejects(f.move(1,'weld2',owner,request),{status:409})
  const next=await f.move(1,'weld2',owner)
  const replay=await enqueue()
  assert.equal(replay.rev,next.rev)
  assert.deepEqual(replay.orders,next.orders)
})
