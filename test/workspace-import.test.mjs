import test from 'node:test'
import assert from 'node:assert/strict'
import {WORKSPACE_KEY,workspaceRequest,orderCosting} from '../workspace.mjs'

const owner={id:'import_owner_test',role:'owner'}
const manager={id:'import_manager_test',role:'manager'}
const clone=value=>structuredClone(value)
const rejects=code=>error=>error.status===code
function memoryStore(){
  const rows=new Map();let sequence=0
  return {
    async get(key){return clone(rows.get(key)?.data??null)},
    async getWithMetadata(key){return clone(rows.get(key)??null)},
    async setJSON(key,data,{onlyIfNew,onlyIfMatch}={}){
      if(onlyIfNew&&rows.has(key)||onlyIfMatch&&rows.get(key)?.etag!==onlyIfMatch)return {modified:false}
      rows.set(key,{etag:String(++sequence),data:clone(data)});return {modified:true}
    }
  }
}
function legacyOrder(index,overrides={}){
  return {id:'import_order_00'+index,direction:'platforms',clientId:'import_client_01',
    vehicle:'Вымышленный автомобиль '+index,plate:'',vin:'',workDescription:'Учебные работы',
    status:'completed',price:150000,estimatedLabor:30000,actualLabor:null,
    estimatedOther:10000,actualOther:null,costsComplete:false,materialsComplete:true,
    dueDate:'2026-12-12',completedDate:'2026-12-10',purchasePrice:null,purchaseDate:null,
    number:'ТЕСТ-'+index,openingPaid:40000,reviewNotes:['Исторические расходы требуют сверки.'],
    source:{sheetId:101,row:index+2,originalStatus:'Готова',startedDate:'2026-12-01',
      completedDate:'2026-12-10',estimatedTotal:90000,remaining:110000,assessment:'Смета',quantity:1,notes:[]},
    ...overrides}
}
function legacyMaterial(id,orderId,price,mode='estimate_only',overrides={}){
  return {id,orderId,name:'Вымышленный материал',quantity:1,unit:'статья',unitPrice:price,
    estimatedQuantity:mode==='estimate_only'?1:null,estimatedUnitPrice:mode==='estimate_only'?price:null,
    status:mode==='estimate_only'?'estimate':'received',note:'Историческая запись; проверить документы.',
    importMode:mode,source:{sheetId:102,row:2,privateMarker:'private_material_source'},...overrides}
}
function payload(){
  const second=legacyOrder(2,{status:'ready',price:300000,estimatedLabor:0,estimatedOther:0,
    completedDate:null,openingPaid:100000,reviewNotes:['Смета без разбивки включает работу. Дата сдачи не указана.']})
  second.source={...second.source,completedDate:null,estimatedTotal:200000,remaining:200000}
  const third=legacyOrder(3,{status:'draft',price:null,estimatedLabor:null,estimatedOther:null,
    materialsComplete:false,completedDate:null,openingPaid:0,vehicle:'Машина не указана',
    reviewNotes:['Неполная историческая запись.']})
  third.source={...third.source,originalStatus:'',completedDate:null,estimatedTotal:null,remaining:0}
  return {format:'sts-legacy-import-v1',
    clients:[{id:'import_client_01',name:'Вымышленный клиент для переноса',phone:'',email:'',note:''}],
    orders:[legacyOrder(1),second,third],materials:[
      legacyMaterial('import_budget_01','import_order_001',50000),
      legacyMaterial('import_budget_02','import_order_002',200000),
      legacyMaterial('import_purchase_01','import_order_001',12345,'actual_only'),
      legacyMaterial('import_purchase_02','import_order_002',1000,'actual_only',{status:'estimate'})
    ],source:{privateMarker:'private_snapshot_marker',paymentJournal:[{order:'ТЕСТ-1',amount:20000}],notes:['Не прибавлять неполный журнал повторно.']},
    totals:{price:450000,openingPaid:140000,estimatedCost:290000,remainder:310000}}
}
const request=data=>({op:'importLegacy',rev:0,nonce:'legacy_import_nonce',payload:data})
function editableOrder(row){
  const {number,reviewNotes,openingPaid,createdAt,createdBy,updatedAt,updatedBy,...record}=row
  return record
}
function editableMaterial(row){
  const {importMode,sourceEstimateId,createdAt,createdBy,updatedAt,updatedBy,amount,estimatedAmount,...record}=row
  return record
}

test('Owner imports one atomic snapshot, preserving budgets, opening balances and private provenance',async()=>{
  const store=memoryStore(),input=payload()
  const result=await workspaceRequest(store,owner,request(input))
  assert.equal(result.rev,1)
  assert.equal(result.orders.length,3);assert.equal(result.clients.length,1);assert.equal(result.materials.length,4)
  assert.equal(result.payments.length,0,'historic journal must not become duplicate payments')
  assert.equal(result.migration.status,'imported')
  assert.deepEqual(result.migration.totals,input.totals)
  assert.deepEqual(result.migration.counts,{clients:1,orders:3,materials:4,estimateLines:2,purchaseLines:2,needsReview:3})
  assert.equal(result.orders[1].status,'ready');assert.equal(result.orders[1].completedDate,null)
  const byId=new Map(result.summary.costing.map(row=>[row.orderId,row]))
  assert.equal(byId.get('import_order_001').estimated.total,90000)
  assert.equal(byId.get('import_order_001').actual.known,12345)
  assert.equal(byId.get('import_order_001').actual.total,null)
  assert.equal(byId.get('import_order_002').estimated.total,200000)
  assert.equal(byId.get('import_order_002').actual.known,0)
  assert.equal(byId.get('import_order_003').estimated.total,null)
  const actual=(await workspaceRequest(store,owner,{op:'load',month:'2026-12'})).summary.actual
  assert.equal(actual.revenue,150000,'ready without a completion date is not monthly revenue')
  assert.equal(actual.grossProfit,null)
  const saved=await store.get(WORKSPACE_KEY)
  assert.deepEqual(saved.legacyImport.source,input.source)
  assert.deepEqual(saved.legacyImport.orderSources[0].source.startedDate,'2026-12-01')
  const staff=await workspaceRequest(store,manager,{op:'load'})
  assert.equal(staff.orders[0].number,'ТЕСТ-1')
  for(const key of ['openingPaid','price','reviewNotes','estimatedLabor'])assert.equal(Object.hasOwn(staff.orders[0],key),false)
  for(const key of ['migration','materials','payments'])assert.equal(Object.hasOwn(staff,key),false)
  const viewer=await workspaceRequest(store,{id:'readonly_fixture',role:'viewer'},{op:'load'})
  assert.equal(viewer.orders[0].openingPaid,40000)
  assert.equal(Object.hasOwn(viewer.migration,'totals'),false)
  for(const secret of ['private_snapshot_marker','private_material_source','orderSources','legacyImport','receipts','estimatedCost']){
    assert.equal(JSON.stringify(staff).includes(secret),false,secret)
  }
})

test('Only owner can import; a populated workspace is not replaced',async()=>{
  for(const role of ['manager','editor','viewer']){
    const store=memoryStore()
    await assert.rejects(workspaceRequest(store,{id:'user_'+role,role},request(payload())),rejects(403))
    assert.equal(await store.get(WORKSPACE_KEY),null)
  }
  const store=memoryStore()
  await workspaceRequest(store,manager,{op:'upsertClient',rev:0,nonce:'existing_client_nonce',record:{id:'existing_client_01',name:'Не заменять'}})
  const before=await store.get(WORKSPACE_KEY)
  await assert.rejects(workspaceRequest(store,owner,{...request(payload()),rev:1}),rejects(409))
  assert.deepEqual(await store.get(WORKSPACE_KEY),before)
})

test('Repeated import is idempotent even after edits; changed payload and a new nonce cannot duplicate it',async()=>{
  const store=memoryStore(),input=request(payload())
  const [a,b]=await Promise.all([workspaceRequest(store,owner,input),workspaceRequest(store,owner,input)])
  assert.equal(a.rev,1);assert.equal(b.rev,1)
  const {number,...row}=(await workspaceRequest(store,manager,{op:'load'})).orders[0]
  row.workDescription='Уточнённые учебные работы'
  await workspaceRequest(store,manager,{op:'upsertOrder',rev:1,nonce:'after_import_edit',record:row})
  const replay=await workspaceRequest(store,owner,input)
  assert.equal(replay.rev,2);assert.equal(replay.orders[0].workDescription,row.workDescription)
  await assert.rejects(workspaceRequest(store,owner,{...input,nonce:'another_import_nonce',rev:2}),rejects(409))
  const changed=clone(input);changed.payload.orders[0].reviewNotes.push('Изменение')
  await assert.rejects(workspaceRequest(store,owner,changed),rejects(409))
})

test('Bad totals, missing links, duplicate identifiers and inconsistent historic status roll back the whole import',async()=>{
  const mutations=[
    data=>{data.totals.price++},
    data=>{data.totals.openingPaid++},
    data=>{data.totals.estimatedCost++},
    data=>{data.totals.remainder++},
    data=>{data.orders[0].source.estimatedTotal++},
    data=>{data.orders[0].source.remaining++},
    data=>{data.orders[0].clientId='missing_client_01'},
    data=>{data.materials[0].orderId='missing_order_01'},
    data=>{data.orders[1].number=data.orders[0].number},
    data=>{data.orders[1].id=data.orders[0].id},
    data=>{data.materials[1].id=data.materials[0].id},
    data=>{data.orders[1].status='completed';data.orders[1].completedDate='2026-12-11'},
    data=>{data.orders[0].openingPaid=4.2},
    data=>{data.orders[0].costsComplete=true},
    data=>{data.orders[0].actualLabor=0},
    data=>{data.materials[0].importMode='both'},
    data=>{data.materials[0].status='received'},
    data=>{data.materials[2].estimatedUnitPrice=12345},
    data=>{data.materials[0].secretField='not accepted'}
  ]
  for(const mutate of mutations){
    const store=memoryStore(),data=payload();mutate(data)
    await assert.rejects(workspaceRequest(store,owner,request(data)),rejects(400))
    assert.equal(await store.get(WORKSPACE_KEY),null)
  }
})

test('Ordinary edits preserve import metadata and cannot set it, including accounting mode',async()=>{
  const store=memoryStore(),first=await workspaceRequest(store,owner,request(payload()))
  const {number,...record}=(await workspaceRequest(store,manager,{op:'load'})).orders[0]
  record.workDescription='Изменённая работа'
  const staff=await workspaceRequest(store,manager,{op:'upsertOrder',rev:1,nonce:'preserve_import_notes',record})
  assert.equal(staff.orders[0].number,number)
  assert.equal(Object.hasOwn(staff.orders[0],'reviewNotes'),false)
  const edited=await workspaceRequest(store,owner,{op:'load'})
  assert.equal(edited.orders[0].workDescription,record.workDescription)
  assert.equal(edited.orders[0].number,'ТЕСТ-1');assert.equal(edited.orders[0].openingPaid,40000)
  assert.deepEqual(edited.orders[0].reviewNotes,first.orders[0].reviewNotes)
  const sourceBefore=(await store.get(WORKSPACE_KEY)).legacyImport
  for(const key of ['number','openingPaid','reviewNotes','source']){
    const forged={op:'upsertOrder',rev:2,nonce:'forge_import_'+key,record:{...record,[key]:first.orders[0][key]??{}}}
    await assert.rejects(workspaceRequest(store,manager,forged),rejects(403))
    await assert.rejects(workspaceRequest(store,owner,{...forged,record:{...editableOrder(edited.orders[0]),...forged.record}}),rejects(400))
  }
  const material=editableMaterial(edited.materials[0]);material.note='Уточнённое примечание'
  const update={op:'upsertMaterial',rev:2,nonce:'preserve_material_mode',record:material}
  await assert.rejects(workspaceRequest(store,manager,update),rejects(403))
  const updated=await workspaceRequest(store,owner,update)
  assert.equal(updated.materials[0].importMode,'estimate_only')
  await assert.rejects(workspaceRequest(store,owner,{op:'upsertMaterial',rev:3,nonce:'forge_material_mode',record:{...material,importMode:'both'}}),rejects(400))
  assert.deepEqual((await store.get(WORKSPACE_KEY)).legacyImport,sourceBefore)
})

test('Opening balances support later refunds without fabricating dated historical transactions',async()=>{
  const store=memoryStore();await workspaceRequest(store,owner,request(payload()))
  const refund={id:'new_refund_test',orderId:'import_order_001',date:'2026-12-20',type:'refund',amount:30000,note:'Учебный возврат'}
  const update={op:'upsertPayment',rev:1,nonce:'refund_from_opening',record:refund}
  await assert.rejects(workspaceRequest(store,manager,update),rejects(403))
  const state=await workspaceRequest(store,owner,update)
  assert.equal(state.orders[0].openingPaid,40000);assert.equal(state.payments.length,1)
  await assert.rejects(workspaceRequest(store,owner,{op:'upsertPayment',rev:2,nonce:'refund_over_balance',record:{...refund,amount:40001}}),rejects(400))
  assert.equal((await workspaceRequest(store,owner,{op:'load'})).payments[0].amount,30000)
})

test('An archived estimate cannot become an ignored received or ordered purchase through a normal edit',async()=>{
  const store=memoryStore(),before=await workspaceRequest(store,owner,request(payload()))
  const record=editableMaterial(before.materials.find(row=>row.importMode==='estimate_only'))
  for(const status of ['ordered','received']){
    await assert.rejects(workspaceRequest(store,owner,{op:'upsertMaterial',rev:before.rev,
      nonce:'archive_status_'+status,record:{...record,status,unitPrice:60000}}),rejects(409))
  }
  const unchanged=await workspaceRequest(store,owner,{op:'load'})
  assert.equal(unchanged.rev,before.rev)
  assert.deepEqual(unchanged.materials,before.materials)
  assert.equal(unchanged.summary.costing[0].actual.total,null)
  assert.equal(unchanged.summary.costing[0].actual.known,12345)
})

test('An actual-only imported purchase cannot acquire silently ignored estimate values',async()=>{
  const store=memoryStore(),before=await workspaceRequest(store,owner,request(payload()))
  const record=editableMaterial(before.materials.find(row=>row.importMode==='actual_only'))
  await assert.rejects(workspaceRequest(store,owner,{op:'upsertMaterial',rev:before.rev,
    nonce:'actual_only_estimate',record:{...record,estimatedQuantity:1,estimatedUnitPrice:60000}}),rejects(400))
  assert.equal((await workspaceRequest(store,owner,{op:'load'})).rev,before.rev)
})

test('Explicit purchase from an archived estimate preserves the budget and counts the received cost once',async()=>{
  const store=memoryStore(),before=await workspaceRequest(store,owner,request(payload()))
  const source=before.materials.find(row=>row.importMode==='estimate_only')
  const create={op:'purchaseFromLegacyEstimate',rev:before.rev,nonce:'copy_budget_nonce',sourceId:source.id,id:'new_actual_purchase_01'}
  const created=await workspaceRequest(store,owner,create)
  const staff=await workspaceRequest(store,manager,{op:'load'})
  assert.equal(Object.hasOwn(staff,'summary'),false)
  assert.equal(Object.hasOwn(staff,'materials'),false)
  const purchase=created.materials.find(row=>row.id===create.id)
  assert.equal(purchase.importMode,'actual_only');assert.equal(purchase.sourceEstimateId,source.id)
  assert.equal(purchase.status,'ordered');assert.equal(purchase.name,source.name)
  assert.equal(purchase.quantity,source.estimatedQuantity);assert.equal(purchase.unitPrice,source.estimatedUnitPrice)
  assert.equal(purchase.estimatedQuantity,null);assert.equal(purchase.estimatedUnitPrice,null)
  assert.deepEqual(created.materials.find(row=>row.id===source.id),source)
  assert.equal((await workspaceRequest(store,owner,create)).rev,created.rev)
  const record=editableOrder(created.orders.find(row=>row.id===source.orderId))
  await workspaceRequest(store,owner,{op:'upsertOrder',rev:created.rev,nonce:'copy_confirm_costs',
    record:{...record,actualLabor:0,actualOther:0,costsComplete:true}})
  const pending=await workspaceRequest(store,owner,{op:'load'})
  const pendingCost=pending.summary.costing.find(row=>row.orderId===source.orderId)
  assert.equal(pendingCost.estimated.total,90000)
  assert.equal(pendingCost.actual.total,null)
  assert.ok(pendingCost.actual.missing.includes('materialPending:'+purchase.id))
  await workspaceRequest(store,owner,{op:'upsertMaterial',rev:pending.rev,nonce:'copy_receive_material',
    record:{...editableMaterial(purchase),quantity:2,unitPrice:30000,status:'received'}})
  const received=await workspaceRequest(store,owner,{op:'load'})
  const costs=received.summary.costing.find(row=>row.orderId===source.orderId)
  assert.equal(costs.estimated.total,90000,'The archived 50000 budget is not added twice')
  assert.equal(costs.actual.total,72345,'Existing 12345 historical purchase plus the new 60000 receipt')
  assert.equal(costs.grossProfit,77655)
  assert.equal(received.materials.find(row=>row.id===purchase.id).sourceEstimateId,source.id)
  assert.equal((await workspaceRequest(store,owner,create)).materials.filter(row=>row.id===purchase.id).length,1)
  await assert.rejects(workspaceRequest(store,owner,{...create,rev:received.rev,nonce:'copy_same_id_again'}),rejects(409))
  await assert.rejects(workspaceRequest(store,owner,{...create,id:'different_copy_id'}),rejects(409))
})

test('Copying an archive validates role, source, new identifier and order cancellation',async()=>{
  const store=memoryStore(),before=await workspaceRequest(store,owner,request(payload()))
  const create={op:'purchaseFromLegacyEstimate',rev:before.rev,nonce:'blocked_copy_nonce',sourceId:'import_budget_01',id:'blocked_purchase_01'}
  for(const role of ['manager','editor','viewer'])
    await assert.rejects(workspaceRequest(store,{id:'copy_fixture_'+role,role},create),rejects(403))
  for(const [change,status] of [
    [{sourceId:'missing_archive_id'},404],
    [{sourceId:'import_purchase_01'},409],
    [{id:'import_budget_01'},409],
    [{id:'short'},400],
    [{importMode:'both'},400]
  ])await assert.rejects(workspaceRequest(store,owner,{...create,...change}),rejects(status))
  assert.equal((await workspaceRequest(store,owner,{op:'load'})).rev,before.rev)
  const {number,...order}=(await workspaceRequest(store,manager,{op:'load'})).orders[0]
  const cancelled=await workspaceRequest(store,manager,{op:'upsertOrder',rev:before.rev,nonce:'cancel_before_copy',
    record:{...order,status:'cancelled',completedDate:null}})
  await assert.rejects(workspaceRequest(store,owner,{...create,rev:cancelled.rev}),rejects(409))
  assert.equal((await workspaceRequest(store,owner,{op:'load'})).materials.length,before.materials.length)
})

test('Existing materials without an import mode retain their previous estimate and actual behavior',()=>{
  const order={id:'old_order_01',direction:'paint',status:'completed',price:100000,
    estimatedLabor:10000,actualLabor:12000,estimatedOther:0,actualOther:0,materialsComplete:true,costsComplete:true}
  const material={id:'old_material_01',orderId:order.id,quantity:2,unitPrice:7000,
    estimatedQuantity:2,estimatedUnitPrice:5000,status:'received'}
  const costs=orderCosting(order,[material])
  assert.equal(costs.estimated.total,20000);assert.equal(costs.actual.total,26000)
  assert.equal(costs.grossProfit,74000)
})
