import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaceRequest,orderCosting} from '../workspace.mjs'

const owner={id:'owner_fixture',role:'owner'}
const manager={id:'manager_fixture',role:'manager'}
const order={id:'review_order',clientId:'review_client',vehicle:'Вымышленный фургон',direction:'paint',
  status:'completed',completedDate:'2027-01-03',price:100000,estimatedLabor:10000,estimatedOther:0,
  actualLabor:null,actualOther:null,materialsComplete:false,costsComplete:false}
const material={id:'review_material',orderId:order.id,name:'Учебный грунт',unit:'л',
  quantity:1.5,unitPrice:10001,estimatedQuantity:2,estimatedUnitPrice:10000,status:'received'}
const items=[{kind:'labor',name:'Подготовка',amount:1799},{kind:'labor',name:'Окраска',amount:8201},
  {kind:'other',name:'Доставка за счёт поставщика',amount:0}]
const review={orderId:order.id,items,materialsComplete:true,noMaterials:true,confirm:true}
const reviewedOrder={...order,actualLabor:10000,actualOther:0,materialsComplete:true,costsComplete:true}
const status=code=>error=>error.status===code
async function fixture(changes={}){
  let saved=null,sequence=0
  const store={
    async get(){return structuredClone(saved)},
    async getWithMetadata(){return saved?{data:structuredClone(saved),etag:String(saved.rev)}:null},
    async setJSON(key,value,conditions){
      if(saved?conditions.onlyIfMatch!==String(saved.rev):!conditions.onlyIfNew)return {modified:false}
      saved=structuredClone(value)
      return {modified:true}
    }
  }
  const load=(user=owner)=>workspaceRequest(store,user,{op:'load',month:'2027-01'})
  const save=(op,record,user=owner,extra={})=>workspaceRequest(store,user,
    {op,record,rev:saved?.rev??0,nonce:'fixture_nonce_'+(++sequence),...extra})
  const submit=(changes={},user,extra)=>save('reviewCosts',{...review,...changes},user,extra)
  await save('upsertClient',{id:order.clientId,name:'Учебный клиент'})
  await save('upsertOrder',{...order,...changes})
  return {save,load,submit,store}
}

test('Сверка сохраняет частичный черновик, различает ноль и пропуск и подтверждает результат месяца',async()=>{
  const f=await fixture()
  const draft=await f.submit({items:[items[2]],noMaterials:false,confirm:false})
  assert.equal(draft.orders[0].actualOther,0)
  assert.equal(draft.orders[0].actualLabor,null)
  assert.equal(draft.orders[0].costsComplete,false)
  assert.equal(draft.summary.costing[0].actual.total,null)
  assert.deepEqual(draft.summary.costing[0].actual.missing,['labor','noMaterialsUnconfirmed','costsUnconfirmed'])
  assert.equal((await f.load()).summary.actual.grossProfit,null)
  const result=await f.submit()
  const row=result.orders[0]
  assert.deepEqual(row.costReview,{items,noMaterials:true,at:row.updatedAt,by:owner.id})
  assert.equal(row.actualLabor,10000)
  assert.equal(row.actualOther,0)
  assert.equal(result.summary.costing[0].variance,0)
  assert.equal((await f.load()).summary.actual.grossProfit,90000)
  const backup=await workspaceRequest(f.store,owner,{op:'export'})
  assert.deepEqual(backup.data.orders[0].costReview,row.costReview)
})

test('Просмотр детализации и сверка доступны только владельцу, обычная правка не подменяет сверку',async()=>{
  const f=await fixture(),before=await f.submit()
  for(const role of ['manager','editor','viewer']){
    const user={role,id:'fixture_'+role}
    await assert.rejects(f.submit({},user),status(403))
    const staff=await f.load(user)
    assert.equal(staff.orders[0].hasCostReview,role==='viewer'?true:undefined)
    assert.equal(Object.hasOwn(staff.orders[0],'costReview'),false)
    assert.equal(JSON.stringify(staff).includes(items[0].name),false)
  }
  const {number,...visible}=(await f.load(manager)).orders[0]
  for(const fields of [{actualLabor:0},{actualOther:null},{costsComplete:false},{costReview:before.orders[0].costReview}]){
    await assert.rejects(f.save('upsertOrder',{...visible,...fields},manager),status(403))
    await assert.rejects(f.save('upsertOrder',{...reviewedOrder,...fields},owner),status(400))
  }
  assert.equal((await f.load()).rev,before.rev)
  await f.save('upsertOrder',{...visible,workDescription:'Уточнение заказчика'},manager)
  const after=await f.load()
  assert.equal(after.orders[0].workDescription,'Уточнение заказчика')
  assert.deepEqual(after.orders[0].costReview,before.orders[0].costReview)
  assert.equal(after.summary.actual.grossProfit,90000)
})

test('Невалидная детализация и неполное подтверждение не изменяют сохранённые данные',async()=>{
  const f=await fixture(),before=await f.load()
  await assert.rejects(f.submit({orderId:'unknown_order'}),status(404))
  for(const fields of [
    {items:[]},{items:[items[0]]},{items:[items[2]]},{materialsComplete:false},{noMaterials:false},
    {items:null},{items:Array(101).fill(items[0])},{confirm:1},{materialsComplete:null},{noMaterials:'да'},
    {items:[{...items[0],amount:1_000_000_000_000},...items]},{by:'not_owner'}
  ])await assert.rejects(f.submit(fields),status(400))
  for(const change of [{name:''},{name:' '.repeat(5)},{name:'X'.repeat(241)},{kind:'materials'},{unexpected:true},
    ...[null,-1,1.25,'100',Number.MAX_SAFE_INTEGER].map(amount=>({amount}))]){
    await assert.rejects(f.submit({items:[{...items[0],...change}],confirm:false}),status(400))
  }
  assert.deepEqual((await f.load()).orders,before.orders)
  assert.equal((await f.load()).rev,before.rev)
  const max=await f.submit({items:[...Array(99).fill(items[0]),items[2]]})
  assert.equal(max.orders[0].actualLabor,99*items[0].amount)
})

test('Закупки до получения и без цены препятствуют подтверждению, исправления открывают повторную сверку',async()=>{
  const f=await fixture()
  await f.submit()
  for(const change of [{status:'ordered'},{unitPrice:null}]){
    const draft=await f.save('upsertMaterial',{...material,...change})
    assert.equal(draft.orders[0].costsComplete,false)
    assert.equal(draft.orders[0].costReview.noMaterials,false)
    await assert.rejects(f.submit({noMaterials:false}),status(400))
    await assert.rejects(f.submit({confirm:false}),status(400))
  }
  await f.save('upsertMaterial',material)
  await assert.rejects(f.submit(),status(400))
  const verified=await f.submit({noMaterials:false})
  assert.equal(verified.summary.costing[0].actual.total,25002)
  assert.equal(verified.summary.costing[0].variance,-4998)
  const annotated=await f.save('upsertMaterial',{...material,note:'Примечание',estimatedUnitPrice:8000})
  assert.equal(annotated.orders[0].costsComplete,true)
  for(const change of [{unitPrice:20000},{quantity:2},{status:'cancelled'}]){
    const updated=await f.save('upsertMaterial',{...material,...change})
    assert.equal(updated.orders[0].costsComplete,false)
    assert.deepEqual(updated.orders[0].costReview.items,items)
    assert.equal(updated.summary.costing[0].actual.total,null)
    await assert.rejects(f.save('upsertOrder',reviewedOrder),status(400))
    await f.submit({noMaterials:change.status==='cancelled'})
  }
  assert.equal((await f.load()).summary.actual.cost,10000)
})

test('Перепродажа учитывает покупку один раз, изменение цены или полноты аннулирует подтверждение',async()=>{
  const resale={direction:'resale',purchasePrice:60000,purchaseDate:'2027-01-01'}
  const f=await fixture(resale)
  const result=await f.submit()
  assert.equal(result.summary.costing[0].actual.total,70000)
  for(const fields of [{purchasePrice:65000},{purchasePrice:65000,materialsComplete:false}]){
    const updated=await f.save('upsertOrder',{...reviewedOrder,...resale,...fields})
    assert.equal(updated.orders[0].costsComplete,false)
    assert.equal(updated.orders[0].costReview.noMaterials,false)
    assert.equal(updated.summary.costing[0].actual.total,null)
    assert.equal((await f.submit()).summary.costing[0].actual.total,75000)
  }
  const missing=await fixture({direction:'resale'})
  await assert.rejects(missing.submit(),status(400))
})

test('Смета перенесённого заказа не подтверждает нулевые расходы на материалы',()=>{
  const imported={...reviewedOrder,number:'Тест-1'}
  const budget={...material,importMode:'estimate_only',status:'estimate'}
  const result=orderCosting(imported,[budget,{...material,status:'cancelled'}])
  assert.deepEqual(result.actual.missing,['noMaterialsUnconfirmed'])
  assert.equal(result.actual.total,null)
  assert.equal(result.estimated.total,30000)
  assert.equal(orderCosting(reviewedOrder,[]).actual.total,10000)
})

test('Повторная сверка с тем же ключом не создаёт ревизию, изменённый и устаревший запросы отклоняются',async()=>{
  const f=await fixture()
  const token={rev:(await f.load()).rev,nonce:'review_repeat'}
  const [a,b]=await Promise.all([f.submit({},owner,token),f.submit({},owner,token)])
  assert.equal(a.rev,token.rev+1)
  assert.equal(b.rev,a.rev)
  await assert.rejects(f.submit({confirm:false},owner,token),status(409))
  await assert.rejects(f.submit({},owner,{rev:token.rev}),status(409))
  assert.equal((await f.load()).rev,a.rev)
})

test('Сверка отличает отсутствие сумм от явно указанного нуля даже до подтверждения',async()=>{
  const f=await fixture()
  assert.equal((await f.load()).summary.costing[0].actual.hasKnown,false)
  const draft=await f.submit({items:[items[2]],confirm:false})
  const partial=draft.summary.costing[0].actual
  assert.equal(partial.hasKnown,true)
  assert.equal(partial.known,0)
  assert.equal(partial.total,null)
})

test('Зеркало получает агрегаты сверки в рублях без названий внутренних работ',async()=>{
  const {buildWorkspaceProjection}=await import('../workspace-sync.mjs')
  const f=await fixture()
  const projection=async()=>{
    const exported=await workspaceRequest(f.store,owner,{op:'export'})
    const mirror=buildWorkspaceProjection({...exported.data,receipts:[]})
    assert.equal(JSON.stringify(mirror).includes('Только для владельца'),false)
    const sheet=mirror.data.find(t=>t.range.startsWith("'CRM · Себестоимость'!"))
    return Object.fromEntries(sheet.values[0].map((k,i)=>[k,sheet.values[1][i]]))
  }
  const lines=[{kind:'labor',name:'Только для владельца',amount:1975},items[2]]
  await f.submit({items:lines,confirm:false})
  const draft=await projection()
  assert.equal(draft['Известный факт, ₽'],19.75)
  assert.equal(draft['Полный факт, ₽'],'')
  assert.equal(draft['Результат завершённого заказа до общих расходов, ₽'],'')
  await f.submit({items:lines})
  const verified=await projection()
  assert.equal(verified['Полный факт, ₽'],19.75)
  assert.equal(verified['Отклонение факт − смета, ₽'],-80.25)
  assert.equal(verified['Результат завершённого заказа до общих расходов, ₽'],980.25)
})
