import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaceRequest} from '../workspace.mjs'

const owner={id:'fixture_owner',role:'owner'}
const manager={id:'fixture_manager',role:'manager'}
const order={id:'inline_order',direction:'paint',clientId:'inline_client',vehicle:'Тестовый автомобиль',
  status:'completed',price:98000,completedDate:'2031-02-20',materialsComplete:false,costsComplete:false}
const labor={kind:'labor',name:'Подготовка поверхности',plan:10000,actual:8800}
const other={kind:'other',name:'Доставка образца',plan:0,actual:0}
const material={id:'inline_material',name:'Учебный грунт',unit:'л',quantity:1.75,unitPrice:10001,
  estimatedQuantity:2,estimatedUnitPrice:12000,status:'received'}
const direct={...material,id:'direct_item',name:'Разовый расход',quantity:1,unitPrice:3000,
  estimatedQuantity:null,estimatedUnitPrice:null,actualOnly:true}
const record={orderId:order.id,price:105000,purchasePrice:null,items:[labor,other],materials:[],
  materialsComplete:true,noMaterials:true,confirm:true}
const fails=code=>error=>error.status===code

async function fixture(orderFields={}){
  let state=null,sequence=0,writes=0
  const store={
    async get(){return structuredClone(state)},
    async getWithMetadata(){return state?{data:structuredClone(state),etag:String(writes)}:null},
    async setJSON(key,data,options){
      if(state?options.onlyIfMatch!==String(writes):!options.onlyIfNew)return {modified:false}
      writes++
      state=structuredClone(data)
      return {modified:true}
    }
  }
  const load=(user=owner)=>workspaceRequest(store,user,{op:'load',month:'2031-02'})
  const save=(op,value,user=owner,extra={})=>workspaceRequest(store,user,
    {op,rev:state?.rev??0,nonce:'inline_nonce_'+(++sequence),record:value,...extra})
  const submit=(fields={},user,extra)=>save('saveOrderCosts',{...record,...fields},user,extra)
  await save('upsertClient',{id:order.clientId,name:'Учебное предприятие'})
  await save('upsertOrder',{...order,...orderFields})
  return {load,save,submit,get:store.get,writes:()=>writes,addArchive(){
    state.orders[0].number='ТЕСТ-В'
    state.materials.push({...material,orderId:order.id,importMode:'estimate_only',status:'estimate',
      quantity:2,unitPrice:12000,note:'Примечание источника',createdAt:100,createdBy:'fixture_import'})
  }}
}

test('Один черновик сохраняет две стороны статьи, пропуск факта нельзя подтвердить общей суммой',async()=>{
  const f=await fixture()
  const extra={...labor,name:'Проверка',plan:7000,actual:null}
  const items=[labor,extra,{...other,plan:null,actual:500}]
  const draft=await f.submit({price:null,items,confirm:false})
  const first=draft.orders[0],cost=draft.summary.costing[0]
  assert.deepEqual(first.costLines,items)
  assert.deepEqual(first.costReview.items,[{kind:'labor',name:labor.name,amount:8800},
    {kind:'other',name:other.name,amount:500}])
  assert.equal(first.price,null)
  assert.equal(first.estimatedLabor,17000)
  assert.equal(first.actualLabor,8800)
  assert.equal(first.estimatedOther,null)
  assert.equal(first.actualOther,500)
  assert.equal(cost.actual.known,9300)
  assert.ok(cost.actual.missing.includes('lineActual'))
  assert.ok(cost.estimated.missing.includes('linePlan'))
  await assert.rejects(f.submit({items}),fails(400))
  const result=await f.submit({items:[labor,{...extra,actual:0},items[2]]})
  assert.equal(result.summary.costing[0].actual.total,9300)
  assert.equal(result.summary.costing[0].estimated.total,null)
  const complete=await f.submit({items:[labor,{...extra,actual:0},{...items[2],plan:0}]})
  assert.equal(complete.summary.costing[0].estimated.total,17000)
  assert.equal(complete.summary.costing[0].variance,-7700)
  const empty=await f.submit({items:[],confirm:false})
  assert.equal(empty.orders[0].actualLabor,null)
  assert.equal(empty.orders[0].estimatedOther,null)
  assert.deepEqual(empty.orders[0].costReview.items,[])
})

test('Цена, материалы, расходы и результат месяца меняются одним сохранением, повтор не дублирует',async()=>{
  const f=await fixture(),before=f.writes()
  const request={rev:2,nonce:'inline_stable_nonce'}
  const fields={materials:[material,direct],noMaterials:false}
  const result=await f.submit(fields,owner,request)
  assert.equal(f.writes(),before+1)
  assert.equal(result.rev,3)
  assert.equal(result.materials[0].importMode,'both')
  assert.equal(result.materials[1].importMode,'actual_only')
  assert.equal(result.summary.costing[0].estimated.total,34000)
  assert.equal(result.summary.costing[0].actual.total,29302)
  assert.equal((await f.load()).summary.actual.grossProfit,75698)
  const replay=await f.submit(fields,owner,request)
  assert.equal(replay.rev,3)
  assert.equal(f.writes(),before+1)
  await assert.rejects(f.submit({...fields,price:1},owner,request),fails(409))
  await assert.rejects(f.submit(fields,owner,{rev:2}),fails(409))
  const unpatched=await f.submit({noMaterials:false})
  assert.deepEqual(unpatched.materials,result.materials)
  const changed=await f.submit({noMaterials:false,materials:[{...material,status:'cancelled'}]})
  assert.equal(changed.materials[0].status,'cancelled')
  assert.equal(changed.summary.costing[0].actual.total,11800)
})

test('Цена приобретения нужна только для перепродажи, вычитается один раз',async()=>{
  const f=await fixture({direction:'resale',clientId:null})
  await assert.rejects(f.submit(),fails(400))
  const saved=await f.submit({price:250000,purchasePrice:90000})
  assert.equal(saved.orders[0].purchasePrice,90000)
  assert.equal(saved.summary.costing[0].estimated.total,100000)
  assert.equal(saved.summary.costing[0].actual.total,98800)
  assert.equal(saved.summary.costing[0].grossProfit,151200)
  const ordinary=await fixture()
  await assert.rejects(ordinary.submit({purchasePrice:0}),fails(400))
})

test('Построчный ввод остаётся у владельца, сотрудник не заменяет суммы через старую карточку',async()=>{
  const f=await fixture(),saved=await f.submit()
  for(const role of ['editor','manager','viewer']){
    const user={role,id:'inline_'+role}
    await assert.rejects(f.submit({},user),fails(403))
    const staff=await f.load(user)
    assert.equal(staff.orders[0].hasCostLines,role==='viewer'?true:undefined)
    assert.equal(staff.orders[0].hasCostReview,role==='viewer'?true:undefined)
    assert.equal(staff.orders[0].costLines,undefined)
    assert.equal(staff.orders[0].costReview,undefined)
    assert.ok(!JSON.stringify(staff).includes(labor.name))
  }
  const ordinary={...order,materialsComplete:true,costsComplete:true,workDescription:'Тест'}
  const {number,...visible}=(await f.load(manager)).orders[0]
  for(const fields of [{actualOther:null},{estimatedLabor:0},{estimatedOther:null},{costLines:[labor]}]){
    await assert.rejects(f.save('upsertOrder',{...visible,...fields},manager),fails(403))
    await assert.rejects(f.save('upsertOrder',{...ordinary,...fields},owner),fails(400))
  }
  await f.save('upsertOrder',{...visible,workDescription:ordinary.workDescription},manager)
  const live=(await f.load()).orders[0]
  assert.equal(live.workDescription,ordinary.workDescription)
  assert.equal(live.estimatedLabor,10000)
  assert.deepEqual(live.costLines,saved.orders[0].costLines)
  assert.deepEqual(live.costReview,saved.orders[0].costReview)
})

test('Старая сверка сохраняет план и отказывается подтвердить пропавшую статью',async()=>{
  const f=await fixture()
  const extra={...labor,name:'Обработка кромки',plan:520,actual:710}
  await f.submit({items:[labor,other,extra]})
  const changed=[{kind:'labor',name:labor.name.toUpperCase(),amount:1900},
    {kind:'other',name:other.name,amount:0},{kind:'other',name:'Новая статья',amount:501}]
  const old={orderId:order.id,items:changed,materialsComplete:true,noMaterials:true,confirm:true}
  await assert.rejects(f.save('reviewCosts',old),fails(400))
  const view=await f.save('reviewCosts',{...old,confirm:false})
  assert.deepEqual(view.orders[0].costLines,[{...labor,actual:1900},other,{...extra,actual:null},
    {kind:'other',name:'Новая статья',plan:null,actual:501}])
  assert.equal(view.orders[0].estimatedLabor,10520)
  assert.equal(view.orders[0].actualLabor,1900)
  assert.deepEqual(view.orders[0].costReview.items,changed)
})

test('Архив и связанная закупка сохраняют раздельные суммы, статусы и привязки',async()=>{
  const f=await fixture()
  f.addArchive()
  const archive={...material,status:'estimate',estimatedUnitPrice:4000,estimatedQuantity:3}
  const {actualOnly,...actual}=direct
  const receipt={...actual,sourceEstimateId:archive.id}
  const save=materials=>f.submit({noMaterials:false,materials})
  await assert.rejects(save([material]),fails(409))
  await assert.rejects(save([receipt,{...receipt,id:'second_link'}]),fails(409))
  const first=await save([archive,receipt])
  const [budget,purchased]=first.materials
  assert.equal(budget.quantity,3)
  assert.equal(budget.unitPrice,4000)
  assert.equal(budget.note,'Примечание источника')
  assert.equal(budget.createdAt,100)
  assert.equal(purchased.importMode,'actual_only')
  assert.equal(purchased.sourceEstimateId,archive.id)
  assert.equal(first.summary.costing[0].estimated.total,22000)
  assert.equal(first.summary.costing[0].actual.total,11800)
  const revised=await save([{...actual,unitPrice:4099}])
  assert.equal(revised.materials[1].sourceEstimateId,archive.id)
  assert.equal(revised.summary.costing[0].actual.total,12899)
  await assert.rejects(save([{...receipt,id:'second_link'}]),fails(409))
  const result=await save([{...receipt,id:'second_link'},{...actual,status:'cancelled'}])
  assert.equal(result.summary.costing[0].actual.total,11800)
})

test('Подмена материала другого заказа, ложный статус и ошибки последней строки откатывают весь пакет',async()=>{
  const f=await fixture()
  await f.save('upsertOrder',{...order,id:'outside_order'})
  await f.save('upsertMaterial',{...material,id:'outside_material',orderId:'outside_order'})
  const before=await f.get()
  for(const [patch,code] of [
    [{...direct,id:'outside_material'},409],[{...direct,id:material.id},400],[{...direct,status:'ordered'},400],
    [{...direct,estimatedUnitPrice:800},400],[{...direct,importMode:'estimate_only'},400],
    [{...direct,orderId:'outside_order'},400],[{...direct,note:'Подмена'},400],
    [{...material,id:'other_link',estimatedQuantity:null,estimatedUnitPrice:null,sourceEstimateId:'outside_material'},409]
  ])await assert.rejects(f.submit({noMaterials:false,materials:[material,patch]}),fails(code))
  for(const item of [{...labor,plan:null,actual:null},{...labor,plan:1.1},{...labor,actual:-1},
    {...labor,plan:undefined},{...labor,actual:'0'},{...other,kind:'material'},{...other,name:'  '},
    {...labor,actual:1_000_000_000_000}])
    await assert.rejects(f.submit({items:[labor,item,other],materials:[material],noMaterials:false}),fails(400))
  await assert.rejects(f.submit({materials:[material]}),fails(400))
  await assert.rejects(f.submit({orderId:'unknown_order'}),fails(404))
  assert.deepEqual(await f.get(),before)
})
