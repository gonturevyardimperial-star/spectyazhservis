import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'
import {purchaseBookRequest,verifyMaterialVendors,exportPurchaseBook} from './purchase-book.mjs'

// Operational records share one versioned document in the existing private store.
// Store encryption, authentication, sessions and HTTP CSRF checks remain in panel/server.
export const WORKSPACE_KEY = 'business/workspace/v1'
export const DIRECTIONS = Object.freeze([
  {id:'platforms',name:'Платформы'}, {id:'paint',name:'Покраска'},
  {id:'pneuma',name:'Пневма'}, {id:'resale',name:'Перепродажи'},
  {id:'towing',name:'Эвакуация'}, {id:'electrics',name:'Электрика'}
])
const directionIds = DIRECTIONS.map(x=>x.id)
const weldingPosts = ['weld1','weld2','weld3','weld4']
const stations = ['',...directionIds,'welding',...weldingPosts,'queue']
const moveStages = new Map([
  ['queue','В очереди на сварку'],...weldingPosts.map(id=>[id,'Сварка']),
  ['platforms','Сборка платформы'],['paint','Покраска'],['pneuma','Монтаж пневмоподвески'],
  ['electrics','Электромонтаж'],['towing','Эвакуация'],['resale','Подготовка к продаже']
])
const orderStatuses = ['draft','in_progress','waiting_parts','ready','completed','cancelled']
const activeOrder = order=>order.status!=='completed'&&order.status!=='cancelled'
const materialStatuses = ['estimate','ordered','received','cancelled']
const MAX_MONEY = 1_000_000_000_000
const MAX_TOTAL = 9_000_000_000_000_000
const MAX_ROWS = 10000
const object = value=>value!==null&&typeof value==='object'&&!Array.isArray(value)
const shape = (value,keys)=>object(value)&&Object.keys(value).every(key=>keys.includes(key))
const idOK = value=>typeof value==='string'&&/^[A-Za-z0-9_-]{8,80}$/.test(value)
const count = value=>Number.isSafeInteger(value)&&value>=0
const money = value=>value===null||count(value)&&value<=MAX_MONEY
const fail = (status=400)=>{throw Object.assign(new Error('Workspace request rejected'),{status})}
const check = (value,status=400)=>{if(!value)fail(status)}
const clone = value=>structuredClone(value)
const nowSeconds = ()=>Math.floor(Date.now()/1000)
const roleOf = user=>user?.role==='owner'?'owner':['editor','manager'].includes(user?.role)?'manager':user?.role==='viewer'?'viewer':null
const writable = user=>['owner','manager'].includes(roleOf(user))
// Managers can only exchange these operational fields. Order numbers are read-only.
const managerFields={
  clients:['id','name','phone','email'],
  orders:['id','direction','clientId','vehicle','plate','vin','workDescription','status','stage','dueDate','completedDate'],
  materials:['id','name','quantity','unit','status']
}
const pick=(record,keys)=>Object.fromEntries(keys.map(key=>[key,record[key]]))
const dateOK = value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value
const monthOK = value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(value)
const monthNow = ()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).format(new Date())
const nullableDate = value=>value===null||dateOK(value)
function text(value,max,required=false){
  check(typeof value==='string'&&value.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))
  const result=value.trim();check(!required||result.length>0);return result
}
function amountSum(values){
  const result=values.reduce((sum,value)=>sum+value,0)
  check(Number.isSafeInteger(result)&&Math.abs(result)<=MAX_TOTAL)
  return result
}
function roundRatio(value,numerator,denominator){
  // All trusted monetary arithmetic has an integer result, including fractional quantities.
  const result=(BigInt(value)*BigInt(numerator)+BigInt(Math.floor(denominator/2)))/BigInt(denominator)
  check(result<=BigInt(MAX_TOTAL));return Number(result)
}
function emptyScenario(month=monthNow()){
  return {month,goal:null,fixedCosts:null,otherCosts:null,
    tax:{mode:'unknown',rateBps:null,amount:null},
    directions:directionIds.map(id=>({id,volume:0,price:null,materials:null,labor:null,other:null,capacity:null}))}
}
function emptyState(){
  return {schema:1,rev:0,clients:[],orders:[],materials:[],payments:[],proposals:[],
    scenario:emptyScenario(),receipts:[],updatedAt:null}
}
function stateOf(value){
  if(value===null||value===undefined)return emptyState()
  check(value.schema===1&&count(value.rev)&&['clients','orders','materials','payments','proposals','receipts'].every(k=>Array.isArray(value[k]))&&object(value.scenario),503)
  return value
}
async function atomic(store,modify){
  for(let attempt=0;attempt<5;attempt++){
    const previous=await store.getWithMetadata(WORKSPACE_KEY)
    const state=stateOf(previous?.data)
    const next=modify(clone(state))
    if(next===undefined)return state
    const response=await store.setJSON(WORKSPACE_KEY,next,previous?{onlyIfMatch:previous.etag}:{onlyIfNew:true})
    if(response.modified)return next
  }
  fail(409)
}

function clientRecord(raw){
  check(shape(raw,['id','name','phone','email','note'])&&idOK(raw.id))
  const email=text(raw.email??'',254)
  check(!email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  return {id:raw.id,name:text(raw.name,160,true),phone:text(raw.phone??'',80),email,note:text(raw.note??'',2000)}
}
const actualMaterial=row=>row&&row.status!=='cancelled'&&row.importMode!=='estimate_only'
function reopenReview(order){
  order.costsComplete=false
  order.costReview.noMaterials=false
}
function applyProduction(record,raw,previous,state){
  // Absent fields are edits from older clients. Keep empty fields out of v1 exports.
  const stage=Object.hasOwn(raw,'stage')?raw.stage:previous?.stage??''
  check(typeof stage==='string'&&!/[\r\n\v\f\u0085\u2028\u2029]/.test(stage))
  const trimmed=text(stage.trim(),80)
  if(trimmed)record.stage=trimmed

  const previousStation=previous&&activeOrder(previous)?previous.station??'':''
  const station=Object.hasOwn(raw,'station')?raw.station:previousStation
  check(stations.includes(station))
  if(!station||!activeOrder(record))return
  if(weldingPosts.includes(station)){
    check(!state.orders.some(row=>row.id!==record.id&&row.station===station&&activeOrder(row)),409)
  }
  record.station=station
  if(station==='queue'){
    // Each committed change advances the shared revision once, even within a second.
    record.queueRank=previousStation==='queue'?previous.queueRank:state.rev+1
    check(count(record.queueRank)&&record.queueRank>0,503)
  }
}
function movedOrderRecord(raw,state){
  check(shape(raw,['orderId','station'])&&idOK(raw.orderId)&&moveStages.has(raw.station))
  const previous=state.orders.find(row=>row.id===raw.orderId)
  check(previous,404)
  check(activeOrder(previous)&&previous.station!==raw.station,409)
  // Keep the stored order, including owner-only fields absent from a manager's view.
  const {queueRank,...record}=previous
  applyProduction(record,{station:raw.station,stage:moveStages.get(raw.station)},previous,state)
  return record
}
function orderRecord(raw,state){
  check(shape(raw,['id','direction','clientId','vehicle','plate','vin','workDescription','status','station','stage','price','estimatedLabor','actualLabor','estimatedOther','actualOther','costsComplete','materialsComplete','dueDate','completedDate','purchasePrice','purchaseDate'])&&idOK(raw.id))
  check(directionIds.includes(raw.direction)&&orderStatuses.includes(raw.status))
  check(raw.clientId===null||idOK(raw.clientId)&&state.clients.some(x=>x.id===raw.clientId))
  check(raw.direction==='resale'||raw.clientId!==null)
  for(const key of ['price','estimatedLabor','actualLabor','estimatedOther','actualOther','purchasePrice'])check(money(raw[key]??null))
  for(const key of ['dueDate','completedDate','purchaseDate'])check(nullableDate(raw[key]??null))
  check(typeof raw.costsComplete==='boolean'&&typeof raw.materialsComplete==='boolean')
  check(raw.status!=='completed'||dateOK(raw.completedDate))
  check(raw.status==='completed'||raw.completedDate==null)
  check(raw.direction==='resale'||raw.purchasePrice==null&&raw.purchaseDate==null)
  if(raw.direction==='resale'&&raw.purchaseDate&&raw.completedDate)check(raw.purchaseDate<=raw.completedDate)
  const previous=state.orders.find(x=>x.id===raw.id)
  // Reclassifying an order after procurement would silently change its accounting context.
  check(!previous||previous.direction===raw.direction||!state.materials.some(x=>x.orderId===raw.id)&&!state.payments.some(x=>x.orderId===raw.id),409)
  const record={id:raw.id,direction:raw.direction,clientId:raw.clientId,
    vehicle:text(raw.vehicle,240,true),plate:text(raw.plate??'',40),vin:text(raw.vin??'',40),
    workDescription:text(raw.workDescription??'',5000),status:raw.status,
    price:raw.price??null,estimatedLabor:raw.estimatedLabor??null,actualLabor:raw.actualLabor??null,
    estimatedOther:raw.estimatedOther??null,actualOther:raw.actualOther??null,
    costsComplete:raw.costsComplete,materialsComplete:raw.materialsComplete,
    dueDate:raw.dueDate??null,completedDate:raw.completedDate??null,
    purchasePrice:raw.purchasePrice??null,purchaseDate:raw.purchaseDate??null,
    // Import-only facts cannot be forged or erased by an ordinary order edit.
    number:previous?.number??null,reviewNotes:clone(previous?.reviewNotes??[]),
    openingPaid:previous?.openingPaid??0}
  if(previous?.costLines){
    // Older order forms may omit protected totals, but may not replace them.
    for(const key of ['estimatedLabor','estimatedOther']){
      check(!Object.hasOwn(raw,key)||record[key]===previous[key])
      record[key]=previous[key]
    }
    record.costLines=clone(previous.costLines)
  }
  if(previous?.costReview){
    // Only the owner's review can replace its item totals or attest them again.
    for(const key of ['actualLabor','actualOther','costsComplete']){
      check(!Object.hasOwn(raw,key)||record[key]===previous[key])
      record[key]=previous[key]
    }
    record.costReview=clone(previous.costReview)
    if(['purchasePrice','materialsComplete','direction'].some(key=>record[key]!==previous[key]))reopenReview(record)
  }else if(record.number&&record.costsComplete){
    // Imported budgets alone cannot establish that materials cost zero.
    check(state.materials.some(row=>row.orderId===record.id&&actualMaterial(row)))
  }
  applyProduction(record,raw,previous,state)
  return record
}
function managerRecord(key,raw,state){
  const previous=state[key].find(row=>row.id===raw.id)
  const fields=previous?{...pick(previous,managerFields[key]),...raw}:{...raw}
  if(key==='clients'){
    const client=clientRecord(fields)
    if(previous)client.note=previous.note
    return {...previous,...client}
  }
  check(!previous||fields.direction===previous.direction,403)
  // Recover the hidden fields from the same atomic revision. A manager can never
  // submit these values, including zeroes or blank placeholders from an old UI.
  const approved=previous?pick(previous,['price','estimatedLabor','actualLabor','estimatedOther','actualOther',
    'costsComplete','materialsComplete','purchasePrice','purchaseDate']):{costsComplete:false,materialsComplete:false}
  if(fields.stage===undefined)delete fields.stage
  if(fields.status!=='completed'&&!Object.hasOwn(raw,'completedDate'))fields.completedDate=null
  const order=orderRecord({...fields,...approved},state)
  // The validator decides whether a station, queue entry and stage still apply.
  // Keep any other private metadata already attached to this order.
  const {station,queueRank,stage,...retained}=previous??{}
  return {...retained,...order}
}
function materialRecord(raw,state){
  check(shape(raw,['id','orderId','name','quantity','unit','unitPrice','estimatedQuantity','estimatedUnitPrice','status','note'])&&idOK(raw.id)&&idOK(raw.orderId))
  check(state.orders.some(x=>x.id===raw.orderId)&&materialStatuses.includes(raw.status))
  check(Number.isFinite(raw.quantity)&&raw.quantity>0&&raw.quantity<=1_000_000&&Math.abs(raw.quantity*1000-Math.round(raw.quantity*1000))<1e-7)
  check(money(raw.unitPrice??null))
  const previous=state.materials.find(x=>x.id===raw.id)
  check(!previous||previous.orderId===raw.orderId,409)
  // An imported budget is an archival estimate, not a purchasing record.
  // Receiving it would show a cost that the actual ledger intentionally omits.
  check(previous?.importMode!=='estimate_only'||['estimate','cancelled'].includes(raw.status),409)
  // Receiving a material can change quantity/price without rewriting its estimate.
  // A receipt entered without an earlier estimate must not invent a baseline.
  const estimatedQuantity=Object.hasOwn(raw,'estimatedQuantity')?raw.estimatedQuantity:
    previous?previous.estimatedQuantity:raw.status==='received'?null:raw.quantity
  const estimatedUnitPrice=Object.hasOwn(raw,'estimatedUnitPrice')?raw.estimatedUnitPrice:
    previous?previous.estimatedUnitPrice:raw.status==='received'?null:raw.unitPrice??null
  check(estimatedQuantity===null||Number.isFinite(estimatedQuantity)&&estimatedQuantity>0&&estimatedQuantity<=1_000_000&&Math.abs(estimatedQuantity*1000-Math.round(estimatedQuantity*1000))<1e-7)
  check(money(estimatedUnitPrice))
  check(previous?.importMode!=='actual_only'||estimatedQuantity===null&&estimatedUnitPrice===null)
  const item={id:raw.id,orderId:raw.orderId,name:text(raw.name,240,true),quantity:raw.quantity,
    unit:text(raw.unit,24,true),unitPrice:raw.unitPrice??null,estimatedQuantity,estimatedUnitPrice,
    status:raw.status,note:text(raw.note??'',2000),importMode:previous?.importMode??'both',
    sourceEstimateId:previous?.sourceEstimateId??null}
  if(previous?.managerRequest)item.managerRequest=true
  if(previous?.vendorId)item.vendorId=previous.vendorId
  if(item.unitPrice!==null)materialAmount(item)
  if(estimatedQuantity!==null&&estimatedUnitPrice!==null)materialAmount(item,true)
  return item
}
function setMaterialVendor(row,raw){
  if(Object.hasOwn(raw,'vendorId')){
    if(raw.vendorId)row.vendorId=raw.vendorId
    else delete row.vendorId
  }
  return row
}
function purchasedMaterial(raw,state){
  check(object(raw))
  const {vendorId,...fields}=raw
  if(Object.hasOwn(raw,'vendorId')){
    // Attaching a supplier never supplies a price or clears a private note.
    const previous=state.materials.find(row=>row.id===raw.id)
    if(previous){
      if(!Object.hasOwn(raw,'unitPrice'))fields.unitPrice=previous.unitPrice
      if(!Object.hasOwn(raw,'note'))fields.note=previous.note
    }
  }
  return setMaterialVendor(materialRecord(fields,state),raw)
}
function managerMaterials(state,orderId,includeVendor=true){
  check(state.orders.some(order=>order.id===orderId),404)
  const items=state.materials.filter(row=>row.orderId===orderId&&actualMaterial(row))
    .map(row=>{
      const item=pick(row,managerFields.materials)
      if(includeVendor&&row.vendorId)item.vendorId=row.vendorId
      // Historical purchases pending verification are not new requests.
      if(row.importMode==='actual_only'&&!row.managerRequest&&row.status==='estimate')item.status='unverified'
      return item
    })
  return {rev:state.rev,orderId,items}
}
// The manual contact book is independent of messenger recipients.
export async function readTelegramMaterials(store,orderId){
  check(idOK(orderId))
  const state=stateOf(await store.get(WORKSPACE_KEY))
  const list=managerMaterials(state,orderId,false)
  const order=state.orders.find(row=>row.id===orderId)
  return {...list,active:activeOrder(order),number:order.number||order.id.slice(0,8).toUpperCase()}
}
function saveOrderMaterials(state,{orderId,items},actor,at){
  const order=state.orders.find(row=>row.id===orderId)
  check(order,404)
  check(activeOrder(order),409)
  // Match against the entire collection, including hidden and cancelled records.
  const existing=new Map(state.materials.map(row=>[row.id,row]))
  const archived=state.materials.some(row=>row.orderId===orderId&&row.importMode==='estimate_only'&&row.status!=='cancelled')
  let costsChanged=false
  for(const item of items){
    const previous=existing.get(item.id)
    if(previous){
      check(previous.orderId===orderId&&actualMaterial(previous),403)
      check(['name','quantity','unit'].every(key=>previous[key]===item[key]),403)
      const allowed=previous.status==='estimate'?['ordered','received','cancelled']:
        previous.status==='ordered'?['received','cancelled']:[]
      const updated=setMaterialVendor({...previous,status:item.status},item)
      const vendorChanged=updated.vendorId!==previous.vendorId
      if(vendorChanged)check(previous.status==='ordered'||previous.status==='estimate'&&
        (previous.importMode!=='actual_only'||previous.managerRequest),409)
      if(previous.status===item.status)check(vendorChanged,409)
      else {check(allowed.includes(item.status),409);costsChanged=true}
      put(state,'materials',updated,actor,at)
    }else{
      check(['estimate','ordered','received'].includes(item.status))
      const row=purchasedMaterial({...item,orderId},state)
      costsChanged=true
      row.managerRequest=true
      // The archived plan already covers this order. A new purchase must not
      // create another budget line, nor silently link to an individual estimate.
      if(archived){row.importMode='actual_only';row.estimatedQuantity=null}
      put(state,'materials',row,actor,at)
    }
  }
  // put reopens itemized reviews, including the no-materials attestation.
  // Earlier orders can have a confirmation without an itemized review.
  if(costsChanged&&!order.costReview){
    order.costsComplete=false
    order.updatedAt=at
    order.updatedBy=actor
  }
}
function paymentRecord(raw,state){
  check(shape(raw,['id','orderId','amount','date','type','note'])&&idOK(raw.id)&&idOK(raw.orderId))
  check(state.orders.some(x=>x.id===raw.orderId)&&['payment','refund'].includes(raw.type)&&money(raw.amount)&&raw.amount>0&&dateOK(raw.date))
  const previous=state.payments.find(x=>x.id===raw.id)
  check(!previous||previous.orderId===raw.orderId,409)
  const candidate={id:raw.id,orderId:raw.orderId,amount:raw.amount,date:raw.date,type:raw.type,note:text(raw.note??'',2000)}
  const opening=state.orders.find(x=>x.id===raw.orderId).openingPaid??0
  const balance=amountSum([opening,...[...state.payments.filter(x=>x.orderId===raw.orderId&&x.id!==raw.id),candidate].map(x=>x.amount*(x.type==='refund'?-1:1))])
  check(balance>=0)
  return candidate
}
function scenarioRecord(raw){
  check(shape(raw,['month','goal','fixedCosts','otherCosts','tax','directions'])&&monthOK(raw.month))
  for(const key of ['goal','fixedCosts','otherCosts'])check(money(raw[key]??null))
  const tax=raw.tax
  check(shape(tax,['mode','rateBps','amount'])&&['unknown','none','revenue','profit','manual'].includes(tax.mode))
  check(tax.rateBps===null||count(tax.rateBps)&&tax.rateBps<=10000)
  check(money(tax.amount??null))
  check(Array.isArray(raw.directions)&&raw.directions.length===directionIds.length&&
    raw.directions.every(row=>object(row)&&directionIds.includes(row.id))&&
    new Set(raw.directions.map(row=>row.id)).size===directionIds.length)
  const rows=directionIds.map(id=>{
    const row=raw.directions.find(x=>x.id===id)
    check(shape(row,['id','volume','price','materials','labor','other','capacity'])&&count(row.volume)&&row.volume<=10000)
    for(const key of ['price','materials','labor','other'])check(money(row[key]??null))
    check(row.capacity===null||count(row.capacity)&&row.capacity<=10000)
    return {id,volume:row.volume,price:row.price??null,materials:row.materials??null,labor:row.labor??null,other:row.other??null,capacity:row.capacity}
  })
  // Keep the entire supported slider range inside exact integer arithmetic.
  amountSum(rows.map(row=>(row.price??0)*10000))
  amountSum(rows.map(row=>amountSum([row.materials??0,row.labor??0,row.other??0])*10000))
  return {month:raw.month,goal:raw.goal??null,fixedCosts:raw.fixedCosts??null,otherCosts:raw.otherCosts??null,
    tax:{mode:tax.mode,rateBps:tax.rateBps,amount:tax.amount??null},directions:rows}
}
function put(state,key,record,actor,at){
  const index=state[key].findIndex(x=>x.id===record.id)
  check(index>=0||state[key].length<MAX_ROWS,413)
  const old=index>=0?state[key][index]:null
  if(key==='materials'&&(actualMaterial(old)||actualMaterial(record))&&
      ['status','name','unit','quantity','unitPrice'].some(field=>record[field]!==old?.[field])){
    // All material writes, including linked purchases and addenda, come through put.
    const order=state.orders.find(row=>row.id===record.orderId)
    if(order?.costReview){
      reopenReview(order)
      order.updatedAt=at;order.updatedBy=actor
    }
  }
  const row={...record,createdAt:old?.createdAt??at,createdBy:old?.createdBy??actor,updatedAt:at,updatedBy:actor}
  if(index<0)state[key].push(row);else state[key][index]=row
}
function rememberReceipt(state,receipt){
  state.receipts.push(receipt)
  if(state.receipts.length>2000)state.receipts.splice(0,state.receipts.length-2000)
}

// Operator-initiated data migration. This is not a workspaceRequest operation.
// The deployment is pinned to one service, release, revision and reviewed
// set of numbers. A restart or concurrent edit cannot reapply the transfer.
export async function parkWaitingOnce(store,env){
  const plan=env.WORKSPACE_PARK_WAITING_ONCE
  if(!plan||plan==='off')return
  const match=/^([a-f0-9]{40})[.](\d+)[.]([a-f0-9]{64})$/.exec(plan)
  if(!match||match[1]!==env.RENDER_GIT_COMMIT||!env.RENDER_SERVICE_ID)return {status:'inactive'}
  const [,commit,revision,expected]=match,actor='system-parking'
  const nonce='park_'+commit
  const at=nowSeconds()
  const result=await atomic(store,state=>{
    if(state.receipts.some(row=>row.actor===actor&&row.nonce===nonce))return
    check(state.rev===Number(revision),409)
    const orders=state.orders.filter(order=>order.status==='waiting_parts'&&
      order.vehicle?.trim()&&order.vehicle.trim().toLowerCase()!=='машина не указана')
    check(orders.length>0&&orders.every(o=>o.number&&idOK(o.id)),409)
    const numbers=orders.map(o=>o.number).sort()
    check(new Set(numbers).size===numbers.length,409)
    const scope=JSON.stringify([env.RENDER_SERVICE_ID,numbers])
    check(createHash('sha256').update(scope).digest('hex')===expected,409)
    const selected=new Map(orders.map(order=>[order.number,order]))
    const changes=[]
    for(const number of numbers){
      const previous=selected.get(number)
      if(previous.station==='queue')continue
      const record={...previous}
      applyProduction(record,{station:'queue'},previous,state)
      changes.push({id:previous.id,from:previous.station??'',rank:record.queueRank})
      put(state,'orders',record,actor,at)
      state.rev++
    }
    if(!changes.length)return
    state.updatedAt=at
    rememberReceipt(state,{nonce,actor,at,request:{op:'parkWaitingOnce',changes}})
    return state
  })
  // Verify the committed document separately. Only totals go to the server log.
  const saved=stateOf(await store.get(WORKSPACE_KEY))
  const receipt=saved.receipts.find(row=>row.actor===actor&&row.nonce===nonce)
  if(!isDeepStrictEqual(saved,result))return {status:'changed-after-read'}
  const waiting=saved.orders.filter(order=>order.status==='waiting_parts')
  const parked=waiting.filter(order=>order.station==='queue')
  const ranks=new Set(saved.orders.filter(o=>o.station==='queue').map(o=>o.queueRank))
  const changes=receipt?.request.changes??[]
  const verified=changes.every(row=>parked.some(o=>o.id===row.id&&o.queueRank===row.rank))&&
    ranks.size===saved.orders.filter(o=>o.station==='queue').length
  return {status:verified?'verified':'changed-since-migration',moved:changes.length,
    parked:parked.length,unassigned:waiting.filter(o=>!o.station).length,total:ranks.size,rev:saved.rev}
}

function purchaseFromLegacyEstimate(state,sourceId,id,actor,at){
  check(idOK(sourceId)&&idOK(id))
  const source=state.materials.find(row=>row.id===sourceId)
  check(source,404)
  check(source.importMode==='estimate_only'&&source.status==='estimate',409)
  const order=state.orders.find(row=>row.id===source.orderId)
  check(order,404);check(order.status!=='cancelled',409)
  check(!state.materials.some(row=>row.id===id),409)
  const record=materialRecord({id,orderId:order.id,name:source.name,
    quantity:source.estimatedQuantity??source.quantity,unit:source.unit,
    unitPrice:source.estimatedUnitPrice,estimatedQuantity:null,estimatedUnitPrice:null,
    status:'ordered',note:source.note??''},state)
  // This is a new internal purchasing record, never an external supplier order.
  // The archival budget remains the estimate; this row contributes only to fact.
  put(state,'materials',{...record,importMode:'actual_only',sourceEstimateId:source.id},actor,at)
}

export function materialAmount(material,estimated=false){
  const price=estimated?material.estimatedUnitPrice:material.unitPrice
  const quantity=estimated?material.estimatedQuantity:material.quantity
  return price==null||quantity==null?null:roundRatio(price,Math.round(quantity*1000),1000)
}

export function orderCosting(order,materials){
  const relevant=materials.filter(x=>x.orderId===order.id&&x.status!=='cancelled')
  function group(actual){
    const missing=[],parts=[]
    const labor=actual?order.actualLabor:order.estimatedLabor
    const other=actual?order.actualOther:order.estimatedOther
    if(labor===null)missing.push('labor');else parts.push(labor)
    if(other===null)missing.push('other');else parts.push(other)
    if(order.costLines?.some(item=>actual?item.plan>0&&item.actual===null:item.actual>0&&item.plan===null))
      missing.push(actual?'lineActual':'linePlan')
    if(order.direction==='resale'){
      if(order.purchasePrice===null)missing.push('purchasePrice');else parts.push(order.purchasePrice)
    }
    for(const row of relevant){
      // Imported budgets and historical purchases are separate source records.
      // Counting both as a normal material would double the estimate or the fact.
      if(actual&&row.importMode==='estimate_only'||!actual&&row.importMode==='actual_only')continue
      if(actual&&row.status!=='received'){missing.push('materialPending:'+row.id);continue}
      const amount=materialAmount(row,!actual)
      if(amount===null)missing.push('materialPrice:'+row.id);else parts.push(amount)
    }
    if(!order.materialsComplete)missing.push('materialsUnconfirmed')
    if(actual&&(order.number||order.costReview)&&!relevant.some(actualMaterial)&&!order.costReview?.noMaterials)missing.push('noMaterialsUnconfirmed')
    if(actual&&!order.costsComplete)missing.push('costsUnconfirmed')
    const known=amountSum(parts),complete=missing.length===0
    return {known,hasKnown:parts.length>0,total:complete?known:null,complete,missing}
  }
  const estimated=group(false),actual=group(true)
  return {orderId:order.id,estimated,actual,
    variance:estimated.complete&&actual.complete?actual.total-estimated.total:null,
    grossProfit:order.status==='completed'&&order.price!==null&&actual.complete?order.price-actual.total:null}
}

function costSubtotal(items,kind,key){
  const amounts=items.filter(row=>row.kind===kind&&row[key]!==null).map(row=>row[key])
  const total=amounts.length?amountSum(amounts):null
  check(money(total))
  return total
}

// The old review dialog replaces only actuals. Keep every planned line, pairing
// each incoming actual with at most one plan of the same kind and name.
function mergeReviewedLines(order,items){
  if(isDeepStrictEqual(items,order.costReview?.items))return order.costLines
  const nameKey=value=>value.normalize().toLowerCase().replace(/\s+/g,' ')
  const lines=order.costLines.filter(line=>line.plan!==null).map(line=>({...line,actual:null}))
  for(const {kind,name,amount} of items){
    const line=lines.find(row=>row.actual===null&&row.kind===kind&&nameKey(row.name)===nameKey(name))
    if(line)line.actual=amount
    else lines.push({kind,name,plan:null,actual:amount})
  }
  return lines
}

function reviewCosts(state,raw,actor,at,lines){
  check(shape(raw,['orderId','items','materialsComplete','noMaterials','confirm'])&&idOK(raw.orderId))
  check(['materialsComplete','noMaterials','confirm'].every(key=>typeof raw[key]==='boolean'))
  check(Array.isArray(raw.items)&&raw.items.length<=100)
  const order=state.orders.find(row=>row.id===raw.orderId)
  check(order,404)
  const items=raw.items.map(row=>{
    check(shape(row,['kind','name','amount'])&&['labor','other'].includes(row.kind))
    check(row.amount!==null&&money(row.amount))
    return {kind:row.kind,name:text(row.name,240,true),amount:row.amount}
  })
  check(!raw.noMaterials||!state.materials.some(row=>row.orderId===order.id&&actualMaterial(row)))
  const record={...order,actualLabor:costSubtotal(items,'labor','amount'),actualOther:costSubtotal(items,'other','amount'),
    materialsComplete:raw.materialsComplete,costsComplete:raw.confirm,
    costReview:{items,noMaterials:raw.noMaterials,at,by:actor}}
  if(lines)record.costLines=lines
  else if(order.costLines)record.costLines=mergeReviewedLines(order,items)
  if(raw.confirm)check(orderCosting(record,state.materials).actual.complete)
  put(state,'orders',record,actor,at)
}

function patchOrderMaterials(state,order,patches,actor,at){
  check(Array.isArray(patches)&&patches.length<=MAX_ROWS)
  const ids=new Set(),linked=new Set()
  for(const patch of patches){
    check(shape(patch,['id','name','unit','quantity','unitPrice','estimatedQuantity','estimatedUnitPrice',
      'status','sourceEstimateId','actualOnly'])&&idOK(patch.id)&&!ids.has(patch.id))
    ids.add(patch.id)
    const previous=state.materials.find(row=>row.id===patch.id)
    check(!previous||previous.orderId===order.id,409)
    const {sourceEstimateId,actualOnly,...fields}=patch
    const link=Object.hasOwn(patch,'sourceEstimateId')
    const direct=Object.hasOwn(patch,'actualOnly')
    check(!link||!previous&&!direct&&idOK(sourceEstimateId))
    check(!direct||!previous&&actualOnly===true)
    if(!previous)check(fields.status!=='cancelled')
    if(previous?.importMode==='estimate_only'){
      // One archival estimate, never a receipt. Keep both representations in sync.
      fields.quantity=fields.estimatedQuantity
      fields.unitPrice=fields.estimatedUnitPrice
    }
    if(link||direct){
      check(fields.estimatedQuantity==null&&fields.estimatedUnitPrice==null)
      fields.estimatedQuantity=null
      fields.estimatedUnitPrice=null
    }
    const record=materialRecord({...fields,orderId:order.id,note:previous?.note??''},state)
    if(link||direct){
      record.importMode='actual_only'
      record.sourceEstimateId=link?sourceEstimateId:null
    }
    if(record.sourceEstimateId&&record.status!=='cancelled'&&(!previous||previous.status==='cancelled'))
      linked.add(record.sourceEstimateId)
    put(state,'materials',record,actor,at)
  }
  // Validate the final state, allowing an explicit cancellation and a replacement
  // in the same save regardless of the ordering of the submitted patches.
  for(const id of linked){
    const source=state.materials.find(m=>m.id===id)
    check(order.status!=='cancelled'&&source?.orderId===order.id&&
      source.importMode==='estimate_only'&&source.status==='estimate',409)
    check(state.materials.filter(m=>m.sourceEstimateId===id&&m.status!=='cancelled').length===1,409)
  }
}

function saveOrderCosts(state,raw,actor,at){
  check(shape(raw,['orderId','items','materials','materialsComplete','noMaterials','confirm','price','purchasePrice'])&&
    idOK(raw.orderId)&&money(raw.price)&&money(raw.purchasePrice))
  const order=state.orders.find(row=>row.id===raw.orderId)
  check(order,404)
  check(order.direction==='resale'||raw.purchasePrice===null)
  check(Array.isArray(raw.items)&&raw.items.length<=200)
  const lines=raw.items.map(row=>{
    check(shape(row,['kind','name','plan','actual'])&&['labor','other'].includes(row.kind))
    check(money(row.plan)&&money(row.actual)&&(row.plan!==null||row.actual!==null))
    return {kind:row.kind,name:text(row.name,240,true),plan:row.plan,actual:row.actual}
  })
  check(lines.filter(line=>line.plan!==null).length<=100)
  const items=lines.filter(line=>line.actual!==null).map(({kind,name,actual})=>({kind,name,amount:actual}))
  patchOrderMaterials(state,order,raw.materials,actor,at)
  order.price=raw.price
  order.purchasePrice=raw.purchasePrice
  order.estimatedLabor=costSubtotal(lines,'labor','plan')
  order.estimatedOther=costSubtotal(lines,'other','plan')
  reviewCosts(state,{orderId:order.id,items,materialsComplete:raw.materialsComplete,
    noMaterials:raw.noMaterials,confirm:raw.confirm},actor,at,lines)
}

export function forecastScenario(scenario){
  const missing=[],revenueParts=[],costParts=[],capacityWarnings=[]
  for(const row of scenario.directions){
    if(row.capacity!==null&&row.volume>row.capacity)capacityWarnings.push(row.id)
    if(!row.volume)continue
    for(const key of ['price','materials','labor','other'])if(row[key]===null)missing.push(row.id+':'+key)
    if(row.price!==null)revenueParts.push(amountSum([row.volume*row.price]))
    // Unknown labor must not erase already known materials or other costs.
    // The full total stays null until every active component is supplied.
    costParts.push(amountSum([row.volume*amountSum(['materials','labor','other'].map(key=>row[key]??0))]))
  }
  for(const key of ['fixedCosts','otherCosts'])if(scenario[key]===null)missing.push(key)
  if(scenario.tax.mode==='unknown'||['revenue','profit'].includes(scenario.tax.mode)&&scenario.tax.rateBps===null||scenario.tax.mode==='manual'&&scenario.tax.amount===null)missing.push('tax')
  const knownRevenue=amountSum(revenueParts),knownVariableCosts=amountSum(costParts)
  const economicsComplete=missing.every(key=>key==='tax')
  const revenue=missing.some(key=>key.endsWith(':price'))?null:knownRevenue
  const variableCosts=missing.some(key=>/:(materials|labor|other)$/.test(key))?null:knownVariableCosts
  const operatingProfit=economicsComplete?amountSum([revenue,-variableCosts,-scenario.fixedCosts,-scenario.otherCosts]):null
  let tax=null
  if(!missing.includes('tax')&&operatingProfit!==null){
    tax=scenario.tax.mode==='none'?0:scenario.tax.mode==='manual'?scenario.tax.amount:
      roundRatio(scenario.tax.mode==='revenue'?revenue:Math.max(0,operatingProfit),scenario.tax.rateBps,10000)
  }
  return {complete:missing.length===0,revenue,variableCosts,knownRevenue,knownVariableCosts,
    fixedCosts:scenario.fixedCosts,otherCosts:scenario.otherCosts,tax,operatingProfit,
    netProfit:tax===null||operatingProfit===null?null:amountSum([operatingProfit,-tax]),missing,capacityWarnings,
    feasible:capacityWarnings.length===0}
}

export function goalScenarios(scenario,forecast=forecastScenario(scenario)){
  if(scenario.goal===null)return {status:'unset',gap:null,alternatives:[]}
  if(!forecast.complete)return {status:'incomplete',gap:null,alternatives:[]}
  const gap=Math.max(0,scenario.goal-forecast.netProfit)
  if(forecast.capacityWarnings.length)return {status:'capacity_limited',gap,alternatives:[],reason:'current_volume_exceeds_capacity'}
  if(!gap)return {status:'met',gap:0,alternatives:[]}
  const alternatives=scenario.directions.map(row=>{
    const capacity=row.capacity,room=capacity===null?10000-row.volume:Math.max(0,capacity-row.volume)
    const base={id:row.id,additionalUnits:null,capacity,feasible:false,reason:null}
    if(['price','materials','labor','other'].some(key=>row[key]===null))return {...base,reason:'incomplete'}
    const contribution=row.price-row.materials-row.labor-row.other
    const afterRevenueTax=scenario.tax.mode==='revenue'?contribution-row.price*scenario.tax.rateBps/10000:contribution
    if(afterRevenueTax<=0||scenario.tax.mode==='profit'&&scenario.tax.rateBps===10000&&scenario.goal>0)return {...base,reason:'no_positive_margin'}
    if(room<=0)return {...base,reason:'capacity'}
    const netAt=additional=>forecastScenario({...scenario,directions:scenario.directions.map(item=>item.id===row.id?{...item,volume:item.volume+additional}:item)}).netProfit
    if(netAt(room)<scenario.goal)return {...base,reason:capacity===null?'range_limit':'capacity'}
    let low=1,high=room
    while(low<high){const mid=Math.floor((low+high)/2);if(netAt(mid)>=scenario.goal)high=mid;else low=mid+1}
    return {...base,additionalUnits:low,feasible:true,reason:capacity===null?'capacity_unknown':null}
  })
  return {status:alternatives.some(x=>x.feasible)?'reachable':alternatives.some(x=>['capacity','range_limit'].includes(x.reason))?'capacity_limited':'unreachable',gap,alternatives}
}

function actualSummary(state,costing,month){
  const byOrder=new Map(costing.map(x=>[x.orderId,x]))
  const directions=DIRECTIONS.map(({id})=>{
    const rows=state.orders.filter(x=>x.direction===id&&x.status==='completed'&&x.completedDate?.startsWith(month+'-'))
    const knownRevenue=amountSum(rows.map(x=>x.price??0))
    const knownCost=amountSum(rows.map(x=>byOrder.get(x.id).actual.known))
    const incomplete=rows.filter(x=>x.price===null||!byOrder.get(x.id).actual.complete).length
    const revenue=rows.every(x=>x.price!==null)?knownRevenue:null
    const cost=rows.every(x=>byOrder.get(x.id).actual.complete)?knownCost:null
    return {id,completed:rows.length,revenue,knownRevenue,cost,knownCost,grossProfit:incomplete?null:knownRevenue-knownCost,incomplete}
  })
  const complete=directions.every(x=>!x.incomplete)
  const revenue=directions.every(x=>x.revenue!==null)?amountSum(directions.map(x=>x.revenue)):null
  const cost=directions.every(x=>x.cost!==null)?amountSum(directions.map(x=>x.cost)):null
  return {directions,complete,revenue,cost,grossProfit:complete?revenue-cost:null}
}

function importSource(raw,max=500000){
  check(object(raw))
  let encoded
  try{encoded=JSON.stringify(raw)}catch{fail()}
  check(typeof encoded==='string'&&encoded.length<=max)
  return clone(raw)
}
function importOrderSource(raw,number,status,completedDate){
  check(shape(raw,['sheetId','row','originalStatus','startedDate','completedDate','estimatedTotal','remaining','assessment','quantity','notes']))
  check(count(raw.sheetId)&&count(raw.row)&&raw.row>=1)
  const originalStatus=text(raw.originalStatus,80)
  check(nullableDate(raw.startedDate)&&nullableDate(raw.completedDate))
  const mapped=originalStatus==='Готова'?(raw.completedDate?'completed':'ready'):
    {'В работе':'in_progress','Ожидает детали':'waiting_parts','':'draft'}[originalStatus]
  check(mapped===status&&completedDate===raw.completedDate)
  check(money(raw.estimatedTotal))
  check(raw.remaining===null||Number.isSafeInteger(raw.remaining)&&Math.abs(raw.remaining)<=MAX_MONEY)
  check(raw.quantity===null||count(raw.quantity))
  check(Array.isArray(raw.notes)&&raw.notes.length<=30)
  return {sheetId:raw.sheetId,row:raw.row,number,originalStatus,
    startedDate:raw.startedDate,completedDate:raw.completedDate,
    estimatedTotal:raw.estimatedTotal,remaining:raw.remaining,quantity:raw.quantity,
    assessment:text(raw.assessment??'',160),notes:raw.notes.map(value=>text(value,1000))}
}
function applyLegacyImport(state,payload,actor,at){
  check(shape(payload,['format','clients','orders','materials','source','totals'])&&payload.format==='sts-legacy-import-v1')
  for(const key of ['clients','orders','materials']){
    check(Array.isArray(payload[key])&&payload[key].length<=MAX_ROWS,413)
    check(payload[key].every(object)&&new Set(payload[key].map(row=>row.id)).size===payload[key].length)
  }
  check(payload.clients.length>0&&payload.orders.length>0)
  check(['clients','orders','materials','payments','proposals'].every(key=>state[key].length===0)&&!state.legacyImport,409)
  const source=importSource(payload.source),orderSources=[],materialSources=[]
  check(shape(payload.totals,['price','openingPaid','estimatedCost','remainder']))
  for(const key of ['price','openingPaid','estimatedCost'])check(count(payload.totals[key])&&payload.totals[key]<=MAX_TOTAL)
  check(Number.isSafeInteger(payload.totals.remainder)&&Math.abs(payload.totals.remainder)<=MAX_TOTAL)
  for(const raw of payload.clients)put(state,'clients',clientRecord(raw),actor,at)
  const numbers=new Set()
  for(const raw of payload.orders){
    const {number:inputNumber,reviewNotes,openingPaid,source:inputSource,...record}=raw
    const number=text(inputNumber,80,true)
    check(!numbers.has(number));numbers.add(number)
    check(Array.isArray(reviewNotes)&&reviewNotes.length<=30)
    check(money(openingPaid)&&openingPaid!==null)
    // Legacy files cannot assign current production stages, stations or queue positions.
    check(!Object.hasOwn(record,'station')&&!Object.hasOwn(record,'stage'))
    // Historical estimates and partial purchases never attest complete actual costs.
    check(record.costsComplete===false&&record.actualLabor===null&&record.actualOther===null)
    const order=orderRecord(record,state)
    const origin=importOrderSource(inputSource,number,order.status,order.completedDate)
    put(state,'orders',{...order,number,openingPaid,reviewNotes:reviewNotes.map(value=>text(value,1000))},actor,at)
    orderSources.push({id:order.id,source:origin})
  }
  for(const raw of payload.materials){
    const {importMode,source:origin,...record}=raw
    check(['estimate_only','actual_only'].includes(importMode))
    const material=materialRecord(record,state)
    if(importMode==='estimate_only'){
      check(material.status==='estimate'&&material.quantity===material.estimatedQuantity&&material.unitPrice===material.estimatedUnitPrice)
    }else check(material.estimatedQuantity===null&&material.estimatedUnitPrice===null)
    put(state,'materials',{...material,importMode},actor,at)
    materialSources.push({id:material.id,source:importSource(origin,10000)})
  }
  const estimates=state.orders.map(order=>{
    const costs=orderCosting(order,state.materials),origin=orderSources.find(row=>row.id===order.id).source
    check(origin.estimatedTotal===null?!costs.estimated.complete&&costs.estimated.known===0:
      costs.estimated.complete&&costs.estimated.total===origin.estimatedTotal)
    if(origin.remaining!==null)check((order.price??0)-order.openingPaid===origin.remaining)
    return costs.estimated.known
  })
  const price=amountSum(state.orders.map(row=>row.price??0))
  const openingPaid=amountSum(state.orders.map(row=>row.openingPaid))
  const totals={price,openingPaid,estimatedCost:amountSum(estimates),remainder:amountSum([price,-openingPaid])}
  check(isDeepStrictEqual(totals,payload.totals))
  state.legacyImport={format:payload.format,at,by:actor,source,orderSources,materialSources,totals,
    counts:{clients:state.clients.length,orders:state.orders.length,materials:state.materials.length,
      estimateLines:state.materials.filter(row=>row.importMode==='estimate_only').length,
      purchaseLines:state.materials.filter(row=>row.importMode==='actual_only').length,
      needsReview:state.orders.filter(row=>row.reviewNotes.length>0).length}}
}

function legacyAddendumInput(payload){
  check(shape(payload,['format','sourceKey','notes','clients','materials','source'])&&
    payload.format==='sts-legacy-addendum-v1'&&idOK(payload.sourceKey))
  for(const key of ['notes','clients','materials']){
    check(Array.isArray(payload[key])&&payload[key].length<=MAX_ROWS,413)
    check(payload[key].every(object)&&new Set(payload[key].map(row=>row.id)).size===payload[key].length)
  }
  check(payload.notes.length+payload.clients.length+payload.materials.length>0)
  const source=importSource(payload.source)
  let encoded
  // This digest identifies a migration payload, including private provenance.
  // Sorting object keys makes a re-encoded JSON file the same import. Array
  // order remains significant because it determines the order of review notes.
  try{encoded=JSON.stringify(payload,(_,value)=>object(value)?
    Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value)}catch{fail()}
  check(Buffer.byteLength(encoded,'utf8')<=500000,413)
  return {payload,source,payloadHash:createHash('sha256').update(encoded).digest('hex')}
}
function applyLegacyAddendum(state,batch,actor,at){
  const {payload,source,payloadHash}=batch
  check(state.legacyImport?.format==='sts-legacy-import-v1',409)
  const ledger=state.legacyAddenda??[]
  check(Array.isArray(ledger),503);check(ledger.length<100,413)
  const noteIds=new Set(ledger.flatMap(row=>row.notes.map(note=>note.id)))
  const notes=[],clientIds=[],materialSources=[]
  for(const raw of payload.notes){
    check(shape(raw,['id','orderId','text'])&&idOK(raw.id)&&idOK(raw.orderId))
    check(!noteIds.has(raw.id),409)
    const order=state.orders.find(row=>row.id===raw.orderId)
    check(order,404)
    const note=text(raw.text,1000,true),previous=order.reviewNotes??[]
    check(previous.length<30,413);check(!previous.includes(note),409)
    order.reviewNotes=[...previous,note];order.updatedAt=at;order.updatedBy=actor
    notes.push({id:raw.id,orderId:order.id,text:note});noteIds.add(raw.id)
  }
  for(const raw of payload.clients){
    const client=clientRecord(raw)
    check(!state.clients.some(row=>row.id===client.id),409)
    put(state,'clients',client,actor,at);clientIds.push(client.id)
  }
  for(const raw of payload.materials){
    check(shape(raw,['id','orderId','sourceEstimateId','name','quantity','unit','unitPrice','status','note','source'])&&
      idOK(raw.id)&&idOK(raw.orderId)&&idOK(raw.sourceEstimateId))
    check(['estimate','ordered','received'].includes(raw.status))
    check(!state.materials.some(row=>row.id===raw.id),409)
    const estimate=state.materials.find(row=>row.id===raw.sourceEstimateId)
    check(estimate,404)
    check(estimate.importMode==='estimate_only'&&estimate.status==='estimate'&&estimate.orderId===raw.orderId,409)
    const order=state.orders.find(row=>row.id===raw.orderId)
    check(order,404);check(order.status!=='cancelled',409)
    const {source:origin,sourceEstimateId,...record}=raw
    const material=materialRecord({...record,estimatedQuantity:null,estimatedUnitPrice:null},state)
    put(state,'materials',{...material,importMode:'actual_only',sourceEstimateId},actor,at)
    materialSources.push({id:material.id,sourceEstimateId,source:importSource(origin,10000)})
  }
  // A durable per-source ledger survives the ordinary receipt retention limit.
  // It also keeps raw source details out of operational rows and staff views.
  state.legacyAddenda=[...ledger,{format:payload.format,sourceKey:payload.sourceKey,payloadHash,
    at,by:actor,source,notes,clientIds,materialSources,
    counts:{notes:notes.length,clients:clientIds.length,materials:materialSources.length}}]
}

export function workspaceView(raw,user,{month}={}){
  check(roleOf(user),403)
  const state=stateOf(raw),role=roleOf(user)
  check(month===undefined||monthOK(month))
  if(role==='manager')return {
    rev:state.rev,role,canEdit:true,directions:DIRECTIONS.map(({id,name})=>({id,name})),
    clients:state.clients.map(row=>pick(row,managerFields.clients)),
    orders:state.orders.map(row=>({...pick(row,managerFields.orders),number:row.number??null,stage:row.stage??''}))
  }
  const result={rev:state.rev,role,canEdit:writable(user),directions:clone(DIRECTIONS),
    clients:clone(state.clients),orders:clone(state.orders),
    materials:state.materials.map(row=>({...clone(row),amount:materialAmount(row),estimatedAmount:materialAmount(row,true)})),
    payments:clone(state.payments),proposals:clone(state.proposals),
    migration:state.legacyImport?{status:'imported',importedAt:state.legacyImport.at,counts:clone(state.legacyImport.counts),
      message:'Исторические записи перенесены. Дальнейшие изменения вносите в CRM.'}:
      {status:'not_imported',message:'Новые записи сохраняются в общей базе CRM. Исторический перенос ещё не выполнен.'},
    now:nowSeconds(),updatedAt:state.updatedAt}
  if(role!=='owner')for(const order of result.orders){
    if(order.costLines){
      delete order.costLines
      order.hasCostLines=true
    }
    if(order.costReview){
      delete order.costReview
      order.hasCostReview=true
    }
  }
  if(role==='owner'){
    if(state.legacyImport){
      result.migration.totals=clone(state.legacyImport.totals)
      const addenda=state.legacyAddenda??[]
      result.migration.addenda={batches:addenda.length,
        notes:amountSum(addenda.map(row=>row.counts.notes)),
        clients:amountSum(addenda.map(row=>row.counts.clients)),
        materials:amountSum(addenda.map(row=>row.counts.materials)),
        lastImportedAt:addenda.at(-1)?.at??null}
    }
    result.scenario=clone(state.scenario)
    const costing=state.orders.map(order=>orderCosting(order,state.materials))
    const forecast=forecastScenario(state.scenario)
    const selectedMonth=month??state.scenario.month
    result.summary={month:selectedMonth,costing,actual:actualSummary(state,costing,selectedMonth),forecast,goal:goalScenarios(state.scenario,forecast)}
  }
  return result
}

export async function workspaceRequest(store,user,body){
  check(roleOf(user),403)
  if(['loadPurchaseBook','saveVendor','saveCatalogItem','importPriceList'].includes(body?.op)){
    check(writable(user),403)
    return purchaseBookRequest(store,body)
  }
  const manager=roleOf(user)==='manager'
  if(body?.op==='loadOrderMaterials'){
    check(manager,403)
    check(shape(body,['op','orderId'])&&idOK(body.orderId))
    return managerMaterials(stateOf(await store.get(WORKSPACE_KEY)),body.orderId)
  }
  const isManagerMaterials=body?.op==='saveOrderMaterials'
  if(isManagerMaterials){
    check(manager&&shape(body.record,['orderId','items']),403)
    const {orderId,items}=body.record
    check(idOK(orderId)&&Array.isArray(items)&&items.length>0&&items.length<=50)
    check(items.every(item=>shape(item,[...managerFields.materials,'vendorId'])),403)
    check(items.every(item=>idOK(item.id))&&new Set(items.map(item=>item.id)).size===items.length)
  }else if(manager&&body?.op!=='load'){
    check(body?.op==='upsertClient'||body?.op==='upsertOrder',403)
    const key=body.op==='upsertClient'?'clients':'orders'
    check(shape(body.record,managerFields[key]),403)
    check(idOK(body.record.id))
  }
  if(body?.op==='load'){
    check(shape(body,['op','month'])&&(body.month===undefined||monthOK(body.month)))
    return workspaceView(await store.get(WORKSPACE_KEY),user,{month:body.month})
  }
  if(body?.op==='export'){
    check(user.role==='owner',403);check(shape(body,['op']))
    const state=stateOf(await store.get(WORKSPACE_KEY))
    const {receipts,...data}=state
    const book=await exportPurchaseBook(store)
    if(book)data.purchaseBook=book
    return {format:'sts-workspace-v1',exportedAt:nowSeconds(),data:clone(data)}
  }
  check(writable(user),403)
  const operations={upsertClient:['clients',clientRecord],upsertOrder:['orders',orderRecord],moveOrder:['orders',movedOrderRecord],
    upsertMaterial:['materials',purchasedMaterial],upsertPayment:['payments',paymentRecord]}
  const isScenario=body?.op==='saveScenario'
  const isImport=body?.op==='importLegacy'
  const isAddendum=body?.op==='importLegacyAddendum'
  const isPurchase=body?.op==='purchaseFromLegacyEstimate'
  const isReview=body?.op==='reviewCosts'
  const isOrderCosts=body?.op==='saveOrderCosts'
  check(isScenario||isImport||isAddendum||isPurchase||isReview||isOrderCosts||isManagerMaterials||Object.hasOwn(operations,body?.op??''))
  if(isScenario||isImport||isAddendum||isReview||isOrderCosts)check(user.role==='owner',403)
  check(shape(body,isScenario?['op','rev','nonce','scenario']:isImport||isAddendum?['op','rev','nonce','payload']:
    isPurchase?['op','rev','nonce','sourceId','id']:['op','rev','nonce','record'])&&count(body.rev)&&idOK(body.nonce))
  if(isPurchase)check(idOK(body.sourceId)&&idOK(body.id))
  if(isManagerMaterials||body.op==='upsertMaterial')
    await verifyMaterialVendors(store,isManagerMaterials?body.record.items:[body.record])
  const at=nowSeconds()
  const addendum=isAddendum?legacyAddendumInput(body.payload):null
  const saved=await atomic(store,state=>{
    const receipt=state.receipts.find(x=>x.nonce===body.nonce&&x.actor===user.id)
    const request={op:body.op,payload:isAddendum?{sourceKey:body.payload.sourceKey,payloadHash:addendum.payloadHash}:
      isScenario?body.scenario:isImport?body.payload:
      isPurchase?{sourceId:body.sourceId,id:body.id}:body.record}
    if(receipt){check(isDeepStrictEqual(receipt.request,request),409);return undefined}
    if(isAddendum){
      const previous=(state.legacyAddenda??[]).find(row=>row.sourceKey===body.payload.sourceKey)
      if(previous){
        check(previous.payloadHash===addendum.payloadHash,409)
        // A new nonce replay is bound to this same source without another
        // business revision or a second copy of the large imported payload.
        rememberReceipt(state,{nonce:body.nonce,actor:user.id,request,at})
        return state
      }
    }
    check(state.rev===body.rev,409)
    if(isImport)applyLegacyImport(state,body.payload,user.id,at)
    else if(isAddendum)applyLegacyAddendum(state,addendum,user.id,at)
    else if(isPurchase)purchaseFromLegacyEstimate(state,body.sourceId,body.id,user.id,at)
    else if(isReview)reviewCosts(state,body.record,user.id,at)
    else if(isOrderCosts)saveOrderCosts(state,body.record,user.id,at)
    else if(isManagerMaterials)saveOrderMaterials(state,body.record,user.id,at)
    else if(isScenario)state.scenario=scenarioRecord(body.scenario)
    else {
      const [key,validate]=operations[body.op]
      const record=manager?managerRecord(key,body.record,state):validate(body.record,state)
      put(state,key,record,user.id,at)
    }
    // Validate derived values before committing, regardless of the caller's role.
    // A manager cannot save a row that makes the owner's view unrenderable.
    const costs=state.orders.map(order=>orderCosting(order,state.materials))
    const months=new Set([state.scenario.month,...state.orders
      .filter(order=>order.status==='completed').map(order=>order.completedDate.slice(0,7))])
    for(const month of months)actualSummary(state,costs,month)
    goalScenarios(state.scenario,forecastScenario(state.scenario))
    state.rev++;state.updatedAt=at
    rememberReceipt(state,{nonce:body.nonce,actor:user.id,request,at})
    return state
  })
  return isManagerMaterials?managerMaterials(saved,body.record.orderId):workspaceView(saved,user)
}

export async function readOrderForSupply(store,user,orderId){
  check(roleOf(user)==='owner',403);check(idOK(orderId))
  const state=stateOf(await store.get(WORKSPACE_KEY))
  const row=state.orders.find(x=>x.id===orderId)
  check(row,404);check(row.status!=='cancelled',409)
  return {id:row.id,direction:row.direction,directionName:DIRECTIONS.find(x=>x.id===row.direction).name,
    vehicle:row.vehicle,plate:row.plate,vin:row.vin,workDescription:row.workDescription,
    materials:state.materials.filter(x=>x.orderId===row.id&&x.status!=='cancelled').map(({id,name,quantity,unit,note})=>({id,name,quantity,unit,note}))}
}

export async function addTrustedSupplyReport(store,report){
  // This export is called only by the authenticated, verified worker bridge.
  // It is deliberately absent from the user-controlled workspace operations.
  check(shape(report,['jobId','orderId','title','text','sources','createdBy'])&&idOK(report.jobId)&&idOK(report.orderId))
  const title=text(report.title,240,true),result=text(report.text,14000,true)
  check(typeof report.createdBy==='string'&&report.createdBy.length>0&&report.createdBy.length<=100)
  check(Array.isArray(report.sources)&&report.sources.length<=10)
  const sources=report.sources.map(value=>{
    check(typeof value==='string'&&value.length<=4096)
    let url;try{url=new URL(value)}catch{fail()}
    check(url.protocol==='https:'&&!url.username&&!url.password);return url.href
  })
  const saved=await atomic(store,state=>{
    const existing=state.proposals.find(x=>x.jobId===report.jobId)
    if(existing){check(existing.orderId===report.orderId,409);return undefined}
    const order=state.orders.find(x=>x.id===report.orderId)
    check(order,404);check(order.status!=='cancelled',409)
    check(state.proposals.length<MAX_ROWS,413)
    state.proposals.push({id:report.jobId,jobId:report.jobId,orderId:report.orderId,title,text:result,
      sources:[...new Set(sources)],createdBy:report.createdBy,createdAt:nowSeconds(),status:'proposal'})
    state.rev++;state.updatedAt=nowSeconds();return state
  })
  return clone(saved.proposals.find(x=>x.jobId===report.jobId))
}
