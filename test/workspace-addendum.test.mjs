import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {WORKSPACE_KEY,workspaceRequest,DIRECTIONS} from '../workspace.mjs'
import {serve} from '../panel.mjs'

const owner={id:'addendum_owner_fixture',name:'Fixture owner',role:'owner'}
const manager={id:'addendum_manager_fixture',name:'Fixture manager',role:'manager'}
const clone=value=>structuredClone(value)
const rejects=status=>error=>error.status===status
function memoryStore(){
  const rows=new Map();let sequence=0
  return {async touch(){},
    async get(key){return clone(rows.get(key)?.data??null)},
    async getWithMetadata(key){return clone(rows.get(key)??null)},
    snapshot(){return clone([...rows])},
    async setJSON(key,data,{onlyIfNew,onlyIfMatch}={}){
      if(onlyIfNew&&rows.has(key)||onlyIfMatch&&rows.get(key)?.etag!==onlyIfMatch)return {modified:false}
      rows.set(key,{etag:String(++sequence),data:clone(data)});return {modified:true}
    }
  }
}
function primary(){
  const orders=[1,2].map(n=>({id:'addendum_order_00'+n,direction:n===1?'platforms':'paint',clientId:'addendum_client_01',
    vehicle:'Учебная машина '+n,plate:'',vin:'',workDescription:'Исходные учебные работы '+n,
    status:n===1?'completed':'in_progress',price:n===1?100000:80000,
    estimatedLabor:n===1?10000:20000,actualLabor:null,estimatedOther:n===1?5000:0,actualOther:null,
    costsComplete:false,materialsComplete:true,dueDate:null,completedDate:n===1?'2026-12-10':null,
    purchasePrice:null,purchaseDate:null,number:'УЧЕБНЫЙ-'+n,openingPaid:n===1?20000:0,
    reviewNotes:['Исходная заметка '+n],source:{sheetId:201,row:n+2,
      originalStatus:n===1?'Готова':'В работе',startedDate:null,completedDate:n===1?'2026-12-10':null,
      estimatedTotal:n===1?40000:30000,remaining:80000,quantity:1,assessment:'Смета',notes:[]}}))
  return {format:'sts-legacy-import-v1',
    clients:[{id:'addendum_client_01',name:'Вымышленная организация',phone:'',email:'',note:''}],orders,
    materials:orders.map((order,index)=>({id:'addendum_budget_0'+(index+1),orderId:order.id,
      name:'Архивная смета '+index,quantity:1,unit:'статья',unitPrice:index===0?25000:10000,
      estimatedQuantity:1,estimatedUnitPrice:index===0?25000:10000,status:'estimate',note:'',
      importMode:'estimate_only',source:{sheetId:202,row:index+2}})),
    source:{marker:'PRIVATE_PRIMARY_FIXTURE'},
    totals:{price:180000,openingPaid:20000,estimatedCost:70000,remainder:160000}}
}
function payload(){
  return {format:'sts-legacy-addendum-v1',sourceKey:'addendum_batch_fixture_01',
    notes:[
      {id:'addendum_note_001',orderId:'addendum_order_001',text:'Следующее действие: уточнить учебную комплектацию.'},
      {id:'addendum_note_002',orderId:'addendum_order_002',text:'Производство: проверить подготовку учебной машины.'}
    ],
    clients:[{id:'addendum_prospect_01',name:'Вымышленный потенциальный клиент',phone:'',email:'',note:'Обращение без заказа.'}],
    materials:[
      {id:'addendum_purchase_01',orderId:'addendum_order_001',sourceEstimateId:'addendum_budget_01',
        name:'Вымышленный профиль',quantity:6,unit:'м',unitPrice:24000,status:'estimate',note:'Статус уточняется.',
        source:{marker:'PRIVATE_PURCHASE_FIXTURE_01',delivery:null,payment:null,date:null}},
      {id:'addendum_purchase_02',orderId:'addendum_order_002',sourceEstimateId:'addendum_budget_02',
        name:'Вымышленная краска',quantity:10,unit:'л',unitPrice:null,status:'received',note:'Получено; цена не указана.',
        source:{marker:'PRIVATE_PURCHASE_FIXTURE_02',delivery:'Получено',payment:'Оплачено',date:'2026-12-22',total:null}}
    ],
    source:{projectId:'PRIVATE_ADDENDUM_PROJECT_FIXTURE',backupSha256:'a'.repeat(64),
      backupTimestamp:'2026-12-31T12:00:00+03:00',trainingRevision:12,protectedRevision:8}}
}
const input=(rev,data=payload(),nonce='addendum_import_nonce')=>({op:'importLegacyAddendum',rev,nonce,payload:data})
async function fixture(){
  const store=memoryStore()
  await workspaceRequest(store,owner,{op:'importLegacy',rev:0,nonce:'addendum_primary_nonce',payload:primary()})
  await workspaceRequest(store,owner,{op:'upsertPayment',rev:1,nonce:'addendum_payment_nonce',
    record:{id:'addendum_payment_01',orderId:'addendum_order_001',amount:5000,date:'2026-12-15',type:'payment',note:'После первичного переноса'}})
  await workspaceRequest(store,owner,{op:'saveScenario',rev:2,nonce:'addendum_scenario_nonce',scenario:{
    month:'2026-12',goal:200000,fixedCosts:30000,otherCosts:0,tax:{mode:'none',rateBps:null,amount:null},
    directions:DIRECTIONS.map(({id})=>({id,volume:id==='paint'?2:0,price:100000,materials:20000,labor:10000,other:0,capacity:4}))}})
  const before=await store.get(WORKSPACE_KEY)
  return {store,before,body:input(before.rev)}
}
function unchangedOrder(row){
  const {reviewNotes,updatedAt,updatedBy,...rest}=row
  return rest
}

test('Addendum appends full notes, standalone prospects and actual-only purchases without changing budgets or cash',async()=>{
  const {store,before,body}=await fixture()
  const result=await workspaceRequest(store,owner,body),saved=await store.get(WORKSPACE_KEY)
  assert.equal(result.rev,before.rev+1)
  assert.deepEqual(result.orders.map(unchangedOrder),before.orders.map(unchangedOrder))
  assert.deepEqual(saved.scenario,before.scenario)
  assert.deepEqual(saved.payments,before.payments)
  assert.deepEqual(saved.legacyImport,before.legacyImport)
  assert.deepEqual(saved.materials.slice(0,2),before.materials)
  assert.deepEqual(saved.clients[0],before.clients[0])
  assert.equal(result.clients.length,2)
  assert.equal(result.orders.some(row=>row.clientId==='addendum_prospect_01'),false)
  for(let i=0;i<2;i++)assert.deepEqual(result.orders[i].reviewNotes,[...before.orders[i].reviewNotes,body.payload.notes[i].text])
  assert.deepEqual(result.summary.costing.map(row=>row.estimated.total),[40000,30000])
  assert.equal(result.summary.actual.revenue,100000)
  assert.equal(result.summary.actual.grossProfit,null)
  const [pending,received]=saved.materials.slice(2)
  assert.equal(pending.importMode,'actual_only');assert.equal(pending.status,'estimate')
  assert.equal(pending.estimatedQuantity,null);assert.equal(pending.estimatedUnitPrice,null)
  assert.equal(pending.sourceEstimateId,'addendum_budget_01')
  assert.equal(received.importMode,'actual_only');assert.equal(received.status,'received');assert.equal(received.unitPrice,null)
  const first=result.summary.costing[0].actual,second=result.summary.costing[1].actual
  assert.ok(first.missing.includes('materialPending:'+pending.id))
  assert.ok(second.missing.includes('materialPrice:'+received.id))
  assert.equal(first.total,null);assert.equal(second.total,null)
  assert.equal(first.known,0);assert.equal(second.known,0)
  assert.deepEqual(result.migration.addenda,{batches:1,notes:2,clients:1,materials:2,lastImportedAt:saved.legacyAddenda[0].at})
})

test('Only owner can add a supplement and a completed primary import is required',async()=>{
  for(const role of ['manager','editor','viewer']){
    const {store,before,body}=await fixture()
    await assert.rejects(workspaceRequest(store,{id:'fixture_'+role,role},body),rejects(403))
    assert.deepEqual(await store.get(WORKSPACE_KEY),before)
  }
  const empty=memoryStore()
  await assert.rejects(workspaceRequest(empty,owner,input(0)),rejects(409))
  assert.equal(await empty.get(WORKSPACE_KEY),null)
})

test('Private addendum provenance is retained in owner export and never in staff or operational projections',async()=>{
  const {store,before,body}=await fixture()
  await workspaceRequest(store,owner,body)
  const exported=await workspaceRequest(store,owner,{op:'export'})
  assert.equal(exported.format,'sts-workspace-v1')
  const ledger=exported.data.legacyAddenda[0]
  assert.equal(ledger.sourceKey,body.payload.sourceKey)
  assert.match(ledger.payloadHash,/^[a-f0-9]{64}$/)
  assert.deepEqual(ledger.source,body.payload.source)
  assert.deepEqual(ledger.materialSources.map(row=>row.source),body.payload.materials.map(row=>row.source))
  assert.deepEqual(ledger.notes,body.payload.notes)
  assert.deepEqual(exported.data.payments,before.payments)
  assert.equal(Object.hasOwn(exported.data,'receipts'),false)
  for(const role of ['owner','manager','editor','viewer']){
    const view=await workspaceRequest(store,{id:'fixture_'+role,role},{op:'load'})
    const serialized=JSON.stringify(view)
    for(const field of ['PRIVATE_ADDENDUM','PRIVATE_PURCHASE','backupSha256','payloadHash','sourceKey','legacyAddenda']){
      assert.equal(serialized.includes(field),false,role+' leaked '+field)
    }
    if(role!=='owner'){
      assert.equal(Object.hasOwn(view,'scenario'),false);assert.equal(Object.hasOwn(view,'summary'),false)
      if(role==='viewer')assert.equal(Object.hasOwn(view.migration,'addenda'),false)
      else{
        for(const key of ['migration','materials','payments'])assert.equal(Object.hasOwn(view,key),false)
        for(const line of body.payload.notes)assert.equal(serialized.includes(line.text),false)
        assert.equal(serialized.includes(body.payload.clients[0].note),false)
      }
      await assert.rejects(workspaceRequest(store,{id:'fixture_'+role,role},{op:'export'}),rejects(403))
    }
  }
})

test('Concurrent receipt replay adds each purchase once and durable source replay survives edits and receipt expiry',async()=>{
  const {store,before,body}=await fixture()
  body.payload.materials[1].unitPrice=1234
  const [a,b]=await Promise.all([
    workspaceRequest(store,owner,body),workspaceRequest(store,owner,{...body,nonce:'addendum_parallel_nonce'})
  ])
  assert.equal(a.rev,before.rev+1);assert.equal(b.rev,a.rev)
  assert.equal(a.summary.costing[1].actual.known,12340)
  assert.equal(a.summary.costing[1].estimated.total,30000)
  assert.equal(a.summary.costing[1].actual.total,null)
  await workspaceRequest(store,manager,{op:'upsertClient',rev:a.rev,nonce:'addendum_client_edit_nonce',
    record:{id:'addendum_prospect_01',name:'Уточнённый вымышленный клиент'}})
  const edited=await store.get(WORKSPACE_KEY)
  edited.receipts=[];await store.setJSON(WORKSPACE_KEY,edited)
  const replay=await workspaceRequest(store,owner,body)
  assert.equal(replay.rev,edited.rev)
  const prospect=replay.clients.find(row=>row.id==='addendum_prospect_01')
  assert.equal(prospect.name,'Уточнённый вымышленный клиент')
  assert.equal(prospect.note,body.payload.clients[0].note)
  assert.equal(replay.materials.filter(row=>row.id==='addendum_purchase_02').length,1)
  assert.equal(replay.summary.costing[1].actual.known,12340)
  const replayed=await store.get(WORKSPACE_KEY)
  assert.deepEqual({...replayed,receipts:[]},edited)
  assert.equal(replayed.receipts.length,1)
  assert.deepEqual(Object.keys(replayed.receipts[0].request.payload).sort(),['payloadHash','sourceKey'])
  const reordered={...body,nonce:'addendum_reencoded_nonce',payload:Object.fromEntries(Object.entries(body.payload).reverse())}
  assert.equal((await workspaceRequest(store,owner,reordered)).rev,edited.rev)
  const afterReplay=await store.get(WORKSPACE_KEY)
  const changed=clone(body);changed.nonce='addendum_changed_nonce';changed.payload.source.protectedRevision++
  await assert.rejects(workspaceRequest(store,owner,changed),rejects(409))
  const reused=clone(reordered);reused.rev=afterReplay.rev;reused.payload.sourceKey='new_source_same_nonce'
  reused.payload.notes=[{id:'new_note_same_nonce',orderId:'addendum_order_001',text:'Не должна добавиться'}]
  reused.payload.clients=[];reused.payload.materials=[]
  await assert.rejects(workspaceRequest(store,owner,reused),rejects(409))
  assert.deepEqual(await store.get(WORKSPACE_KEY),afterReplay)
})

test('A reused nonce with changed data and overlapping identifiers cannot replace a prior supplement',async()=>{
  const {store,body}=await fixture()
  await workspaceRequest(store,owner,body)
  const saved=await store.get(WORKSPACE_KEY)
  const changed=clone(body);changed.payload.notes[0].text='Другой текст'
  await assert.rejects(workspaceRequest(store,owner,changed),rejects(409))
  for(const field of ['notes','clients','materials']){
    const extra=payload();extra.sourceKey='another_addendum_batch';extra.notes=[];extra.clients=[];extra.materials=[]
    extra[field]=[clone(body.payload[field][0])]
    await assert.rejects(workspaceRequest(store,owner,input(saved.rev,extra,'duplicate_'+field+'_nonce')),rejects(409))
    assert.deepEqual(await store.get(WORKSPACE_KEY),saved)
  }
})

test('An invalid later entry rolls back every earlier note, client, purchase and ledger write',async()=>{
  const mutations=[
    [data=>{data.notes[1].orderId='missing_order_fixture'},404],
    [data=>{data.notes[1].text='а'.repeat(1001)},400],
    [data=>{data.notes[1].text='Исходная заметка 2'},409],
    [data=>{data.clients[0].id='addendum_client_01'},409],
    [data=>{data.materials[1].id='addendum_budget_02'},409],
    [data=>{data.materials[1].sourceEstimateId='addendum_budget_01'},409],
    [data=>{data.materials[1].sourceEstimateId='missing_estimate_fixture'},404],
    [data=>{data.materials[1].sourceEstimateId='addendum_purchase_01';data.materials[1].orderId='addendum_order_001'},409],
    [data=>{data.materials[1].unitPrice=-1},400],
    [data=>{data.materials[1].unitPrice=0.1},400],
    [data=>{data.materials[1].estimatedUnitPrice=12345},400],
    [data=>{data.materials[1].status='cancelled'},400],
    [data=>{data.materials[1].source='unstructured'},400],
    [data=>{data.notes.push(clone(data.notes[0]))},400],
    [data=>{data.payments=[{amount:12345}]},400],
    [data=>{data.sourceKey='short'},400],
    [data=>{data.source.longText='я'.repeat(250000)},413],
    [data=>{data.notes=[];data.clients=[];data.materials=[]},400]
  ]
  for(const [change,status] of mutations){
    const {store,before,body}=await fixture();change(body.payload)
    await assert.rejects(workspaceRequest(store,owner,body),rejects(status))
    assert.deepEqual(await store.get(WORKSPACE_KEY),before)
  }
})

test('An archived cancellation and the per-order note limit reject the whole supplement',async()=>{
  for(const mode of ['order','estimate','notes']){
    const {store,body}=await fixture(),state=await store.get(WORKSPACE_KEY)
    if(mode==='order'){state.orders[1].status='cancelled';state.orders[1].completedDate=null}
    else if(mode==='estimate')state.materials[1].status='cancelled'
    else state.orders[1].reviewNotes=Array.from({length:30},(_,i)=>'Учебная заметка '+i)
    await store.setJSON(WORKSPACE_KEY,state)
    await assert.rejects(workspaceRequest(store,owner,body),rejects(mode==='notes'?413:409))
    assert.deepEqual(await store.get(WORKSPACE_KEY),state)
  }
})

test('New pending or unpriced purchases reopen the owner review without rewriting itemized labor or other expenses',async()=>{
  const {store}=await fixture()
  let view=await workspaceRequest(store,owner,{op:'load'})
  for(const order of view.orders){
    const {number,reviewNotes,openingPaid,createdAt,createdBy,updatedAt,updatedBy,...record}=order
    const direct={op:'upsertOrder',rev:view.rev,nonce:'complete_'+order.id,
      record:{...record,actualLabor:1000,actualOther:2000,costsComplete:true}}
    await assert.rejects(workspaceRequest(store,manager,direct),rejects(403))
    await assert.rejects(workspaceRequest(store,owner,direct),rejects(400))
    view=await workspaceRequest(store,owner,{op:'reviewCosts',rev:view.rev,nonce:'review_'+order.id,
      record:{orderId:order.id,materialsComplete:true,noMaterials:true,confirm:true,
        items:[{kind:'labor',name:'Работы',amount:1000},{kind:'other',name:'Доставка',amount:2000}]}})
  }
  const before=await store.get(WORKSPACE_KEY)
  const complete=await workspaceRequest(store,owner,{op:'load'})
  assert.deepEqual(complete.summary.costing.map(row=>row.actual.total),[3000,3000])
  const result=await workspaceRequest(store,owner,input(before.rev))
  assert.deepEqual(result.orders.map(unchangedOrder),before.orders.map(order=>({
    ...unchangedOrder(order),costsComplete:false,costReview:{...order.costReview,noMaterials:false}
  })))
  assert.deepEqual(result.summary.costing.map(row=>row.actual.total),[null,null])
  assert.deepEqual(result.summary.costing.map(row=>row.actual.known),[3000,3000])
  assert.equal(result.summary.actual.grossProfit,null)
  assert.deepEqual(result.summary.costing.map(row=>row.estimated.total),[40000,30000])
})

test('Different simultaneous supplements cannot ignore a changed revision',async()=>{
  const {store,before}=await fixture()
  const make=(key,id,text)=>input(before.rev,{format:'sts-legacy-addendum-v1',sourceKey:key,
    notes:[{id,orderId:'addendum_order_001',text}],clients:[],materials:[],source:{fixture:true}},'nonce_'+id)
  const bodies=[make('addendum_race_a','addendum_race_note_a','Первая дополнительная заметка'),
    make('addendum_race_b','addendum_race_note_b','Вторая дополнительная заметка')]
  const results=await Promise.allSettled(bodies.map(body=>workspaceRequest(store,owner,body)))
  assert.equal(results.filter(row=>row.status==='fulfilled').length,1)
  assert.equal(results.find(row=>row.status==='rejected').reason.status,409)
  const saved=await store.get(WORKSPACE_KEY)
  assert.equal(saved.rev,before.rev+1);assert.equal(saved.legacyAddenda.length,1)
  assert.equal(saved.orders[0].reviewNotes.length,before.orders[0].reviewNotes.length+1)
  assert.deepEqual(saved.payments,before.payments);assert.deepEqual(saved.scenario,before.scenario)
})

test('Authenticated preview endpoints refuse addenda without touching live or preview data or external services',async t=>{
  const {store,before,body}=await fixture(),origin='https://portal.example.invalid'
  const oldEnv=process.env
  process.env={...oldEnv,WORKSPACE_SHEETS_GATEWAY:'',WORKSPACE_SHEETS_AUTH:'',WORKSPACE_SHEETS_ID:''}
  t.after(()=>{process.env=oldEnv})
  const network=t.mock.method(globalThis,'fetch',async()=>{throw new Error('External requests are disabled')})
  const cookie=randomBytes(32).toString('base64url')
  await store.setJSON('auth',{users:[owner],sessions:[{id:owner.id,key:createHash('sha256').update(cookie).digest('hex'),exp:Math.floor(Date.now()/1000)+3600}]})
  const send=async(path,data)=>serve(new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',
    'x-panel':'sts','x-sts-user':owner.id,cookie:'__Host-sts='+cookie},body:JSON.stringify(data)}),{ip:'127.0.0.1'},store,{origin})
  for(const role of ['owner','manager','viewer']){
    assert.equal((await send('/api/preview-'+role,{op:'load'})).status,200)
    const snapshot=store.snapshot()
    assert.equal((await send('/api/preview-'+role,body)).status,403)
    assert.deepEqual(store.snapshot(),snapshot)
  }
  assert.deepEqual(await store.get(WORKSPACE_KEY),before)
  assert.equal(network.mock.callCount(),0)
})
