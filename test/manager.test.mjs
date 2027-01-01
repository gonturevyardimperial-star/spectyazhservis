import test from 'node:test'
import assert from 'node:assert/strict'
import {DIRECTIONS,WORKSPACE_KEY,readOrderForSupply,workspaceRequest,workspaceView} from '../workspace.mjs'

const owner={id:'fixture_owner',role:'owner'}
const manager={id:'fixture_manager',role:'manager'}
const editor={id:'fixture_editor',role:'editor'}
const client={id:'fixture_client',name:'Учебный автопарк',phone:'',email:'client@example.invalid'}
const order={id:'fixture_order',clientId:client.id,direction:'resale',status:'in_progress',
  vehicle:'Тестовый фургон',plate:'',vin:'',workDescription:'Установить платформу',
  stage:'Ожидание поста',dueDate:'2032-04-04',completedDate:null}
const privateText='Тестовая внутренняя запись'
const privateSum=2755137
const reviewed={
  number:'ТЕСТ-190',station:'queue',queueRank:3,
  price:privateSum,purchasePrice:1800000,purchaseDate:'2032-01-02',openingPaid:70000,
  estimatedLabor:8100,estimatedOther:0,actualLabor:8000,actualOther:0,materialsComplete:true,costsComplete:true,
  reviewNotes:[privateText],
  costLines:[{kind:'labor',name:privateText,plan:8100,actual:8000},{kind:'other',name:'Учёт',plan:0,actual:0}],
  costReview:{items:[{kind:'labor',name:privateText,amount:8000},{kind:'other',name:'Учёт',amount:0}],
    noMaterials:false,at:1,by:owner.id}
}

function fixture(){
  const {scenario}=workspaceView(null,owner)
  let state={schema:1,rev:4,scenario,updatedAt:10,receipts:[],
    clients:[{...client,note:privateText,futurePrivateField:privateText}],
    orders:[{...order,...reviewed,futurePrivateField:privateText}],
    materials:[{id:'fixture_part',orderId:order.id,name:privateText,quantity:1,unit:'шт',status:'received',
      estimatedQuantity:1,unitPrice:902,estimatedUnitPrice:900}],
    payments:[{id:'fixture_receipt',orderId:order.id,amount:883,type:'payment',note:privateText}],
    proposals:[{id:'fixture_offer',orderId:order.id,text:privateText}],
    legacyImport:{at:1,counts:{},totals:{price:privateSum},source:{note:privateText}}}
  let writes=0
  const store={
    async get(key){assert.equal(key,WORKSPACE_KEY);return structuredClone(state)},
    async getWithMetadata(key){return {data:await this.get(key),etag:String(writes)}},
    async setJSON(key,next,options){
      assert.equal(key,WORKSPACE_KEY)
      assert.equal(options.onlyIfMatch,String(writes++))
      state=structuredClone(next)
      return {modified:true}
    }
  }
  const send=(actor,body)=>workspaceRequest(store,actor,body)
  const load=(actor=owner)=>send(actor,{op:'load',month:'2032-04'})
  return {send,load,store,writes:()=>writes,state:()=>structuredClone(state)}
}
function expected(rev=4,changes={},contacts={}){
  return {rev,role:'manager',canEdit:true,directions:DIRECTIONS.map(({id,name})=>({id,name})),
    clients:[{...client,...contacts}],orders:[{...order,number:reviewed.number,...changes}]}
}
const save=(op,rev,record)=>({op,rev,record,nonce:'fixture_nonce_'+rev})

test('Оба логина менеджера получают только разрешённые поля при загрузке, записи и её повторе',async()=>{
  for(const user of [manager,editor]){
    const f=fixture()
    assert.deepEqual(workspaceView(f.state(),user),expected())
    assert.deepEqual(await f.load(user),expected())
    const rename=save('upsertClient',4,{id:client.id,name:'Мастерская'})
    assert.deepEqual(await f.send(user,rename),expected(5,{},{name:'Мастерская'}))
    const edit=save('upsertOrder',5,{id:order.id,workDescription:'Проверить платформу'})
    const saved=expected(6,{workDescription:edit.record.workDescription},{name:'Мастерская'})
    assert.deepEqual(await f.send(user,edit),saved)
    assert.deepEqual(await f.send(user,edit),saved)
    assert.equal(f.writes(),2)
    const full=await f.load()
    assert.equal(full.clients[0].note,privateText)
    assert.equal(full.clients[0].futurePrivateField,privateText)
    assert.equal(full.orders[0].futurePrivateField,privateText)
    assert.equal(full.orders[0].workDescription,edit.record.workDescription)
    for(const [key,value] of Object.entries(reviewed))assert.deepEqual(full.orders[0][key],value,key)
    assert.equal(full.materials[0].name,privateText)
    assert.equal(full.payments[0].amount,883)
    assert.equal(full.summary.costing[0].actual.total,1808902)
  }
})

test('Менеджер и прежний редактор не могут запросить служебные операции или записать скрытые поля',async()=>{
  const f=fixture(),before=f.state()
  for(const user of [manager,editor]){
    for(const op of ['export','saveScenario','saveOrderCosts','reviewCosts','moveOrder','upsertPayment',
      'upsertMaterial','purchaseFromLegacyEstimate','importLegacy','importLegacyAddendum','newOperation']){
      await assert.rejects(f.send(user,{op}),{status:403})
    }
    for(const key of [...Object.keys(reviewed),'futurePrivateField','createdBy','updatedBy','hasCostReview']){
      await assert.rejects(f.send(user,save('upsertOrder',4,{...order,[key]:null})),{status:403})
    }
    await assert.rejects(f.send(user,save('upsertOrder',4,{...order,direction:'paint'})),{status:403})
    await assert.rejects(f.send(user,save('upsertClient',4,{...client,note:''})),{status:403})
    await assert.rejects(readOrderForSupply(f.store,user,order.id),{status:403})
  }
  assert.equal(f.writes(),0)
  assert.deepEqual(f.state(),before)
})

test('Новый заказ менеджера создаётся без цен и подтверждений, устаревшие правки отклоняются',async()=>{
  const f=fixture()
  const record={...order,id:'fixture_order_new',direction:'paint',stage:''}
  const create=save('upsertOrder',4,record)
  const created=await f.send(manager,create)
  assert.deepEqual(created.orders[1],{...record,number:null})
  const full=(await f.load()).orders[1]
  for(const key of ['actualLabor','actualOther','estimatedLabor','estimatedOther','price','purchasePrice'])
    assert.equal(full[key],null,key)
  assert.equal(full.materialsComplete,false)
  assert.equal(full.costsComplete,false)
  const edit=save('upsertOrder',5,{id:record.id,status:'ready'})
  const saved=await f.send(editor,edit)
  assert.equal(saved.orders[1].status,'ready')
  assert.equal(saved.orders[1].stage,'')
  assert.deepEqual(await f.send(manager,create),saved)
  await assert.rejects(f.send(manager,{...create,record:{...record,stage:'Монтаж'}}),{status:409})
  await assert.rejects(f.send(manager,{...edit,nonce:'fixture_stale_nonce'}),{status:409})
  assert.equal(f.writes(),2)
})

test('Завершение снимает машину с очереди, а результат заказа видит только владелец',async()=>{
  const f=fixture()
  const finish={status:'completed',completedDate:'2032-04-01',stage:'Выдано'}
  const result=await f.send(manager,save('upsertOrder',4,{id:order.id,...finish}))
  assert.deepEqual(result,expected(5,finish))
  const full=await f.load()
  assert.ok(!Object.hasOwn(full.orders[0],'station')&&!Object.hasOwn(full.orders[0],'queueRank'))
  assert.equal(full.summary.costing[0].grossProfit,privateSum-1808902)
  assert.equal(full.orders[0].costsComplete,true)
})
