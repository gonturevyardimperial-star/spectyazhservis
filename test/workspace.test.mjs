import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WORKSPACE_KEY,DIRECTIONS,workspaceRequest,workspaceView,orderCosting,
  forecastScenario,goalScenarios,readOrderForSupply,addTrustedSupplyReport
} from '../workspace.mjs'

const owner={id:'owner_test_01',role:'owner'}
const manager={id:'manager_test_01',role:'manager'}
const editor={id:'editor_test_01',role:'editor'}
const viewer={id:'viewer_test_01',role:'viewer'}
const clone=x=>structuredClone(x)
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
function fixture(){
  const store=memoryStore();let sequence=0
  return {store,load:(user=owner,month)=>workspaceRequest(store,user,{op:'load',...(month?{month}:{})}),
    async write(op,record,user=owner,extra={}){
      const current=await workspaceRequest(store,user,{op:'load'})
      return workspaceRequest(store,user,{op,rev:current.rev,nonce:'fixture_nonce_'+(++sequence),...(op==='saveScenario'?{scenario:record}:{record}),...extra})
    }}
}
function order(overrides={}){
  return {id:'order_test_01',direction:'paint',clientId:'client_test_01',vehicle:'Тестовый фургон',
    workDescription:'Подготовить и окрасить кабину',status:'draft',price:100000,
    estimatedLabor:10000,actualLabor:10000,estimatedOther:0,actualOther:0,
    costsComplete:true,materialsComplete:true,dueDate:null,completedDate:null,
    purchasePrice:null,purchaseDate:null,...overrides}
}
function material(overrides={}){
  return {id:'material_test_01',orderId:'order_test_01',name:'Тестовая эмаль',quantity:1.5,
    unit:'л',unitPrice:12000,status:'estimate',...overrides}
}
function scenario(overrides={}){
  return {month:'2026-12',goal:200000,fixedCosts:10000,otherCosts:5000,
    tax:{mode:'none',rateBps:null,amount:null},
    directions:DIRECTIONS.map(({id})=>({id,volume:id==='paint'?3:0,price:100000,materials:20000,labor:10000,other:10000,capacity:10})),...overrides}
}
async function seed(f,orders=[order()]){
  await f.write('upsertClient',{id:'client_test_01',name:'Вымышленный автопарк'})
  for(const record of orders)await f.write('upsertOrder',record)
}
const status=code=>error=>error.status===code

test('Одна база связывает одного клиента с шестью направлениями без дублирования',async()=>{
  const f=fixture();await seed(f,DIRECTIONS.map(({id},index)=>order({id:'order_test_'+index,direction:id})))
  const state=await f.load(manager)
  assert.equal(state.clients.length,1);assert.equal(state.orders.length,6)
  assert.deepEqual(new Set(state.orders.map(x=>x.direction)),new Set(DIRECTIONS.map(x=>x.id)))
  assert.ok(state.orders.every(x=>x.clientId===state.clients[0].id))
  assert.equal(Object.hasOwn(state,'migration'),false)
  assert.equal((await f.load(owner)).migration.status,'not_imported')
  assert.equal(state.rev,7)
})

test('Проекция менеджера и наблюдателя не содержит сценарий, сводку и квитанции владельца',async()=>{
  const f=fixture();await seed(f);await f.write('saveScenario',scenario(),owner)
  const full=await f.load()
  assert.equal(full.scenario.goal,200000);assert.ok(full.summary.costing)
  for(const user of [manager,editor,viewer]){
    const data=await f.load(user)
    for(const key of ['scenario','summary','receipts','docs','resources'])assert.equal(Object.hasOwn(data,key),false)
    assert.equal(JSON.stringify(data).includes('netProfit'),false)
    assert.equal(data.canEdit,user.role!=='viewer')
    assert.equal(data.role,user.role==='editor'?'manager':user.role)
    await assert.rejects(f.write('saveScenario',scenario(),user),status(403))
    await assert.rejects(workspaceRequest(f.store,user,{op:'export'}),status(403))
  }
  const state=await f.load(viewer)
  await assert.rejects(workspaceRequest(f.store,viewer,{op:'upsertClient',rev:state.rev,nonce:'viewer_nonce_01',record:{id:'client_test_02',name:'Тест'}}),status(403))
  await assert.rejects(workspaceRequest(f.store,{id:'stranger',role:'other'},{op:'load'}),status(403))
})

test('Повтор запроса идемпотентен; изменённый payload и устаревшая ревизия отклонены',async()=>{
  const f=fixture()
  const request={op:'upsertClient',rev:0,nonce:'repeat_nonce_01',record:{id:'client_test_01',name:'Тест'}}
  const [a,b]=await Promise.all([workspaceRequest(f.store,manager,request),workspaceRequest(f.store,manager,request)])
  assert.equal(a.rev,1);assert.equal(b.rev,1);assert.equal(b.clients.length,1)
  await assert.rejects(workspaceRequest(f.store,manager,{...request,record:{...request.record,name:'Другой'}}),status(409))
  await assert.rejects(workspaceRequest(f.store,manager,{...request,nonce:'different_nonce_01'}),status(409))
  assert.equal((await f.load()).clients[0].name,'Тест')
})

test('Конкурентные разные правки не теряют данные и дают явный конфликт',async()=>{
  const f=fixture()
  const requests=[1,2].map(n=>workspaceRequest(f.store,manager,{op:'upsertClient',rev:0,nonce:'parallel_nonce_0'+n,record:{id:'client_test_0'+n,name:'Тест '+n}}))
  const result=await Promise.allSettled(requests)
  assert.equal(result.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(result.find(x=>x.status==='rejected').reason.status,409)
  assert.equal((await f.load()).clients.length,1)
})

test('Смета материалов сохраняется при фактической поставке с другой ценой и количеством',async()=>{
  const f=fixture();await seed(f)
  await f.write('upsertMaterial',material())
  let state=await f.load(),cost=state.summary.costing[0]
  assert.equal(state.materials[0].estimatedAmount,18000)
  assert.equal(cost.estimated.total,28000)
  assert.equal(cost.actual.total,null)
  assert.ok(cost.actual.missing.includes('materialPending:material_test_01'))
  await f.write('upsertMaterial',material({quantity:2,unitPrice:15000,status:'received'}))
  state=await f.load();cost=state.summary.costing[0]
  assert.equal(state.materials[0].amount,30000)
  assert.equal(state.materials[0].estimatedAmount,18000)
  assert.equal(cost.estimated.total,28000);assert.equal(cost.actual.total,40000)
  assert.equal(cost.variance,12000)
  await f.write('upsertMaterial',material({status:'cancelled'}))
  state=await f.load();cost=state.summary.costing[0]
  assert.equal(cost.actual.total,10000)
})

test('Дробное количество округляется до копейки; неизвестная цена не превращается в ноль',async()=>{
  const f=fixture();await seed(f)
  await f.write('upsertMaterial',material({quantity:0.333,unitPrice:101,status:'received'}))
  let state=await f.load()
  assert.equal(state.materials[0].amount,34)
  assert.equal(state.summary.costing[0].actual.total,10034)
  assert.equal(state.summary.costing[0].estimated.total,null)
  await f.write('upsertMaterial',material({quantity:0.333,unitPrice:null,status:'received'}))
  state=await f.load()
  assert.equal(state.materials[0].amount,null)
  assert.equal(state.summary.costing[0].actual.total,null)
  assert.equal(state.summary.costing[0].actual.known,10000)
})

test('Перепродажа учитывает собственную покупку машины один раз, до продажи прибыль не подтверждает',async()=>{
  const f=fixture();const resale=order({direction:'resale',clientId:null,price:3000000,purchasePrice:2000000,purchaseDate:'2026-12-01',actualLabor:100000,estimatedLabor:100000,actualOther:50000,estimatedOther:50000})
  await seed(f,[resale]);await f.write('upsertMaterial',material({quantity:1,unitPrice:200000,status:'received',estimatedQuantity:1,estimatedUnitPrice:200000}))
  let cost=(await f.load()).summary.costing[0]
  assert.equal(cost.actual.total,2350000);assert.equal(cost.grossProfit,null)
  await f.write('upsertOrder',{...resale,status:'completed',completedDate:'2026-12-20'})
  cost=(await f.load()).summary.costing[0]
  assert.equal(cost.actual.total,2350000);assert.equal(cost.grossProfit,650000)
  await f.write('upsertOrder',{...resale,purchasePrice:null,status:'completed',completedDate:'2026-12-20'})
  cost=(await f.load()).summary.costing[0]
  assert.equal(cost.actual.total,null);assert.equal(cost.grossProfit,null)
  assert.ok(cost.actual.missing.includes('purchasePrice'))
})

test('Факт месяца зависит от выполненных заказов; аванс и отменённый заказ не дают выручку',async()=>{
  const f=fixture()
  const orders=[order({id:'order_test_01',status:'in_progress'}),order({id:'order_test_02',status:'completed',completedDate:'2026-12-14',price:200000}),order({id:'order_test_03',status:'completed',completedDate:'2027-01-02',price:300000}),order({id:'order_test_04',status:'cancelled',price:400000})]
  await seed(f,orders);await f.write('saveScenario',scenario(),owner)
  await f.write('upsertPayment',{id:'payment_test_01',orderId:'order_test_01',amount:50000,date:'2026-12-20',type:'payment'})
  let actual=(await f.load()).summary.actual
  assert.equal(actual.revenue,200000);assert.equal(actual.cost,10000)
  assert.equal(actual.grossProfit,190000)
  assert.equal(Object.hasOwn(actual,'netProfit'),false)
  assert.equal(actual.directions.find(x=>x.id==='paint').completed,1)
  const savedScenario=(await f.load()).scenario
  await f.write('upsertOrder',{...orders[0],status:'completed',completedDate:'2026-12-22'})
  assert.deepEqual((await f.load()).scenario,savedScenario)
  assert.equal((await f.load()).summary.actual.revenue,300000)
  assert.equal((await f.load(owner,'2027-01')).summary.actual.revenue,300000)
})

test('Неполная фактическая себестоимость остаётся неполной даже при установленной галочке',async()=>{
  const f=fixture();await seed(f,[order({status:'completed',completedDate:'2026-12-10',actualLabor:null,actualOther:0,costsComplete:true})])
  await f.write('saveScenario',scenario(),owner)
  const actual=(await f.load()).summary.actual
  assert.equal(actual.complete,false);assert.equal(actual.cost,null);assert.equal(actual.grossProfit,null)
  assert.equal(actual.revenue,100000)
})

test('Прогноз вычитает каждую переменную статью и общие расходы один раз',()=>{
  const input=scenario(),forecast=forecastScenario(input)
  assert.equal(forecast.revenue,300000);assert.equal(forecast.variableCosts,120000)
  assert.equal(forecast.operatingProfit,165000);assert.equal(forecast.netProfit,165000)
  assert.equal(forecast.complete,true)
  const revenueTax=forecastScenario({...input,tax:{mode:'revenue',rateBps:600,amount:null}})
  assert.equal(revenueTax.tax,18000);assert.equal(revenueTax.netProfit,147000)
  const profitTax=forecastScenario({...input,tax:{mode:'profit',rateBps:2000,amount:null}})
  assert.equal(profitTax.tax,33000);assert.equal(profitTax.netProfit,132000)
  const manualTax=forecastScenario({...input,tax:{mode:'manual',rateBps:null,amount:12345}})
  assert.equal(manualTax.netProfit,152655)
})

test('Налоги неизвестны, нулевой объём и убыток имеют отдельные состояния',()=>{
  const unknown=forecastScenario(scenario({tax:{mode:'unknown',rateBps:null,amount:null}}))
  assert.equal(unknown.complete,false);assert.equal(unknown.netProfit,null);assert.equal(unknown.operatingProfit,165000)
  const zero=scenario({fixedCosts:100,otherCosts:0,directions:DIRECTIONS.map(({id})=>({id,volume:0,price:null,materials:null,labor:null,other:null,capacity:null})),tax:{mode:'profit',rateBps:2000,amount:null}})
  const forecast=forecastScenario(zero)
  assert.equal(forecast.complete,true);assert.equal(forecast.revenue,0);assert.equal(forecast.tax,0);assert.equal(forecast.netProfit,-100)
  const input=scenario();input.directions.find(x=>x.id==='paint').materials=null
  assert.equal(forecastScenario(input).netProfit,null)
})

test('Неизвестная статья не убирает уже известные затраты из частичного прогноза',()=>{
  const input=scenario()
  input.directions.find(x=>x.id==='paint').labor=null
  const forecast=forecastScenario(input)
  assert.equal(forecast.knownRevenue,300000)
  assert.equal(forecast.knownVariableCosts,90000)
  assert.equal(forecast.variableCosts,null)
  assert.equal(forecast.operatingProfit,null)
  assert.equal(forecast.netProfit,null)
  assert.deepEqual(forecast.missing,['paint:labor'])
})

test('Обратный расчёт цели проверяет налоги, мощности, убыточный вклад и пограничную копейку',()=>{
  const input=scenario(),goal=goalScenarios(input)
  assert.equal(goal.status,'reachable')
  assert.equal(goal.gap,35000)
  assert.equal(goal.alternatives.find(x=>x.id==='paint').additionalUnits,1)
  const limit=scenario({directions:input.directions.map(x=>({...x,capacity:x.volume}))})
  assert.equal(goalScenarios(limit).status,'capacity_limited')
  const loss=scenario({directions:input.directions.map(x=>({...x,price:100,materials:200}))})
  assert.equal(goalScenarios(loss).status,'unreachable')
  const taxes=scenario({goal:190000,tax:{mode:'revenue',rateBps:600,amount:null}})
  assert.equal(goalScenarios(taxes).alternatives.find(x=>x.id==='paint').additionalUnits,1)
  const excessive=scenario({goal:100000,directions:input.directions.map(x=>({...x,capacity:x.id==='paint'?1:10}))})
  assert.equal(forecastScenario(excessive).feasible,false)
  assert.equal(goalScenarios(excessive).status,'capacity_limited')
  const cents=scenario({goal:1,fixedCosts:0,otherCosts:0,tax:{mode:'revenue',rateBps:5000,amount:null},directions:input.directions.map(x=>({...x,volume:0,price:1,materials:0,labor:0,other:0,capacity:10}))})
  assert.equal(goalScenarios(cents).alternatives[0].additionalUnits,2)
})

test('Обратный расчёт даёт минимальный объём по независимому перебору малых сценариев',()=>{
  const modes=['none','manual','revenue','profit']
  const rates=[0,600,2000,3333,5000,10000]
  // This deliberately uses exhaustive enumeration, independent of the production
  // binary search and marginal-contribution checks.
  function expectedNet(input){
    let sales=0,costs=input.fixedCosts+input.otherCosts
    for(const row of input.directions){
      sales+=row.volume*row.price
      costs+=row.volume*(row.materials+row.labor+row.other)
    }
    const operating=sales-costs
    const tax=input.tax.mode==='none'?0:input.tax.mode==='manual'?input.tax.amount:
      Math.floor((input.tax.mode==='profit'?Math.max(0,operating):sales)*input.tax.rateBps/10000+0.5)
    return operating-tax
  }
  for(let n=0;n<96;n++){
    const input=scenario({fixedCosts:n%13,otherCosts:n%5,
      tax:{mode:modes[n%4],rateBps:rates[Math.floor(n/4)%rates.length],amount:7},
      directions:DIRECTIONS.map(({id},index)=>({id,volume:(n+index)%3,capacity:8,
        price:1+(n*3+index*7)%41,materials:(n+index)%11,labor:index%3,other:n%4}))})
    input.goal=Math.max(0,expectedNet(input)+1+n%25)
    assert.equal(forecastScenario(input).netProfit,expectedNet(input),'forecast '+n)
    const result=goalScenarios(input)
    for(const row of input.directions){
      let minimum=null
      for(let extra=1;extra<=row.capacity-row.volume;extra++){
        const candidate={...input,directions:input.directions.map(item=>item.id===row.id?{...item,volume:item.volume+extra}:item)}
        if(expectedNet(candidate)>=input.goal){minimum=extra;break}
      }
      const actual=result.alternatives.find(item=>item.id===row.id)
      assert.equal(actual.additionalUnits,minimum,`scenario ${n}, ${row.id}`)
      assert.equal(actual.feasible,minimum!==null,`feasibility ${n}, ${row.id}`)
    }
  }
})

test('Связи, даты, чужие финансовые поля и переполнение проверяются до записи',async()=>{
  const f=fixture();await seed(f)
  const rev=(await f.load()).rev
  for(const change of [
    ()=>f.write('upsertOrder',order({clientId:'client_missing'})),
    ()=>f.write('upsertOrder',order({direction:'paint',purchasePrice:100})),
    ()=>f.write('upsertOrder',order({status:'completed',completedDate:'2026-02-30'})),
    ()=>f.write('upsertOrder',order({status:'completed',completedDate:'2026-02-00'})),
    ()=>f.write('upsertOrder',order({completedDate:'2026-12-20'})),
    ()=>f.write('upsertOrder',{...order(),netProfit:100}),
    ()=>f.write('upsertMaterial',material({quantity:0.1234})),
    ()=>f.write('upsertMaterial',material({orderId:'missing_order'})),
    ()=>f.write('upsertMaterial',material({quantity:1000000,unitPrice:1_000_000_000_000})),
    ()=>f.write('saveScenario',scenario({directions:scenario().directions.map(x=>({...x,price:1_000_000_000_000}))}),owner)
  ])await assert.rejects(change,status(400))
  assert.equal((await f.load()).rev,rev)
})

test('Повреждённые строки сценария и недопустимый итог отклоняются без изменения базы',async()=>{
  const f=fixture();await seed(f)
  const before=await f.load()
  for(const value of [null,7,'paint',[],{id:'unknown_direction'}]){
    const input=scenario();input.directions[1]=value
    await assert.rejects(f.write('saveScenario',input,owner),status(400))
  }
  const overflow=scenario({fixedCosts:1_000_000_000_000,otherCosts:1_000_000_000_000,
    tax:{mode:'revenue',rateBps:10000,amount:null},
    directions:DIRECTIONS.map(({id})=>({id,volume:10000,capacity:10000,
      price:100_000_000_000,materials:150_000_000_000,labor:0,other:0}))})
  await assert.rejects(f.write('saveScenario',overflow,owner),status(400))
  const after=await f.load()
  assert.equal(after.rev,before.rev)
  assert.deepEqual(after.scenario,before.scenario)
})

test('Денежный предел факта защищает любой месяц, а не только открытый план',async()=>{
  const f=fixture()
  await seed(f,[1,2].map(n=>order({id:'overflow_order_'+n,status:'completed',completedDate:'2027-02-20'})))
  await f.write('saveScenario',scenario({month:'2026-12'}),owner)
  await f.write('upsertMaterial',material({id:'overflow_material_1',orderId:'overflow_order_1',
    quantity:1000000,unitPrice:8_000_000_000,status:'received'}))
  const before=await f.load(owner,'2027-02')
  assert.equal(before.summary.actual.cost,8_000_000_000_020_000)
  await assert.rejects(f.write('upsertMaterial',material({id:'overflow_material_2',orderId:'overflow_order_2',
    quantity:1000000,unitPrice:8_000_000_000,status:'received'})),status(400))
  const after=await f.load(owner,'2027-02')
  assert.equal(after.rev,before.rev)
  assert.equal(after.materials.length,1)
  assert.equal(after.summary.actual.cost,before.summary.actual.cost)
})

test('Шесть заказов менеджера проходят материалы, поступление, завершение и факт владельца',async()=>{
  const f=fixture()
  await f.write('upsertClient',{id:'client_test_01',name:'Вымышленная тестовая компания'},manager)
  await f.write('saveScenario',scenario(),owner)
  const savedPlan=(await f.load()).scenario
  // Amounts below are whole kopecks, with hand-calculated totals independent of
  // the accounting helpers. The resale acquisition is included only once.
  const cases=[
    ['platforms',80_000_000,9_000_000,1_000_000,35_000_000,0,45_000_000],
    ['paint',16_000_000,3_000_000,500_000,4_000_000,0,7_500_000],
    ['pneuma',4_500_000,600_000,100_000,2_000_000,0,2_700_000],
    ['resale',150_000_000,7_000_000,3_000_000,15_000_000,90_000_000,115_000_000],
    ['towing',1_800_000,500_000,200_000,600_000,0,1_300_000],
    ['electrics',2_600_000,700_000,100_000,700_000,0,1_500_000]
  ]
  for(const [direction,price,labor,other,materials,purchase,cost] of cases){
    const id='flow_order_'+direction
    const record=order({id,direction,status:'in_progress',price,
      estimatedLabor:labor,actualLabor:labor,estimatedOther:other,actualOther:other,
      purchasePrice:direction==='resale'?purchase:null,purchaseDate:direction==='resale'?'2026-12-01':null})
    const intake={id,direction,status:record.status,clientId:record.clientId,
      vehicle:record.vehicle,workDescription:record.workDescription}
    const response=await f.write('upsertOrder',intake,manager)
    assert.equal(Object.hasOwn(response,'summary'),false)
    assert.ok(response.orders.every(row=>!Object.hasOwn(row,'price')))
    await f.write('upsertOrder',record,owner)
    const item=material({id:'flow_material_'+direction,orderId:id,quantity:2.5,unitPrice:materials/2.5,status:'ordered'})
    await assert.rejects(f.write('upsertMaterial',item,manager),status(403))
    await f.write('upsertMaterial',item,owner)
    const pending=(await f.load()).summary.costing.find(x=>x.orderId===id)
    assert.equal(pending.estimated.total,cost)
    assert.equal(pending.actual.total,null)
    await f.write('upsertPayment',{id:'flow_payment_'+direction,orderId:id,amount:price/2,date:'2026-12-10',type:'payment'})
    await f.write('upsertMaterial',{...item,status:'received'})
    const closed=await f.write('upsertOrder',{...intake,status:'completed',completedDate:'2026-12-20'},manager)
    for(const key of ['payments','materials','summary'])assert.equal(Object.hasOwn(closed,key),false)
    const completed=(await f.load()).summary.costing.find(x=>x.orderId===id)
    assert.equal(completed.actual.total,cost)
    assert.equal(completed.variance,0)
    assert.equal(completed.grossProfit,price-cost)
  }
  const result=await f.load()
  assert.equal(result.clients.length,1)
  assert.equal(result.summary.actual.revenue,254_900_000)
  assert.equal(result.summary.actual.cost,173_000_000)
  assert.equal(result.summary.actual.grossProfit,81_900_000)
  assert.equal(result.summary.actual.complete,true)
  assert.ok(result.summary.actual.directions.every(row=>row.completed===1))
  assert.deepEqual(result.scenario,savedPlan)
})

test('Снабжение получает только спецификацию заказа, а не клиента и финансовые показатели',async()=>{
  const f=fixture();await seed(f);await f.write('upsertMaterial',material())
  const spec=await readOrderForSupply(f.store,owner,'order_test_01')
  assert.equal(spec.workDescription,'Подготовить и окрасить кабину')
  assert.equal(spec.materials.length,1)
  assert.deepEqual(Object.keys(spec).sort(),['id','direction','directionName','vehicle','plate','vin','workDescription','materials'].sort())
  for(const key of ['price','unitPrice','clientId','phone','summary','scenario','actualLabor'])assert.equal(JSON.stringify(spec).includes('"'+key+'"'),false)
  for(const user of [manager,editor,viewer])await assert.rejects(readOrderForSupply(f.store,user,'order_test_01'),status(403))
  await assert.rejects(readOrderForSupply(f.store,owner,'order_missing'),status(404))
})

test('Проверенный отчёт агента идемпотентен, переживает параллельную правку и не становится закупкой',async()=>{
  const f=fixture();await seed(f)
  const report={jobId:'research_job_01',orderId:'order_test_01',title:'Тестовые варианты эмали',text:'Предварительное предложение. Наличие требуется уточнить.',sources:['https://supplier.example.invalid/test-material'],createdBy:owner.id}
  await f.write('upsertOrder',order({workDescription:'Уточнённые тестовые работы'}))
  const first=await addTrustedSupplyReport(f.store,report)
  const [replay,second]=await Promise.all([
    addTrustedSupplyReport(f.store,{...report,text:'Повторный ответ не должен переписывать первый'}),
    addTrustedSupplyReport(f.store,{...report,jobId:'research_job_02',title:'Другой вариант'})
  ])
  assert.deepEqual(replay,first)
  assert.equal(second.orderId,'order_test_01')
  const staff=await f.load(manager)
  assert.equal(Object.hasOwn(staff,'proposals'),false)
  assert.equal(JSON.stringify(staff).includes(report.title),false)
  assert.equal(staff.orders[0].workDescription,'Уточнённые тестовые работы')
  const data=await f.load(owner)
  assert.equal(data.proposals.length,2);assert.equal(data.materials.length,0);assert.equal(data.payments.length,0)
  assert.equal(data.orders[0].workDescription,'Уточнённые тестовые работы')
  assert.ok(data.proposals.every(x=>x.status==='proposal'))
  const fake={op:'addTrustedSupplyReport',rev:data.rev,nonce:'fake_report_01',record:{...report,sourceChecked:true}}
  await assert.rejects(workspaceRequest(f.store,manager,fake),status(403))
  await assert.rejects(workspaceRequest(f.store,owner,fake),status(400))
})

test('Сохранённые данные прежнего кабинета не изменяются; экспорт не содержит квитанции и секреты',async()=>{
  const f=fixture()
  await f.store.setJSON('panel',{snapshot:{at:1,values:{orders:4}}})
  await f.store.setJSON('orders',{rows:[{id:'legacy_agent_job'}]})
  await seed(f)
  assert.deepEqual(await f.store.get('panel'),{snapshot:{at:1,values:{orders:4}}})
  assert.deepEqual(await f.store.get('orders'),{rows:[{id:'legacy_agent_job'}]})
  const backup=await workspaceRequest(f.store,owner,{op:'export'})
  assert.equal(backup.format,'sts-workspace-v1')
  assert.equal(backup.data.orders.length,1)
  assert.equal(Object.hasOwn(backup.data,'receipts'),false)
  assert.equal(backup.data.schema,1)
  const raw=await f.store.get(WORKSPACE_KEY)
  const projected=workspaceView(raw,manager)
  projected.orders[0].vehicle='Changed outside store'
  assert.equal((await f.load()).orders[0].vehicle,'Тестовый фургон')
})
