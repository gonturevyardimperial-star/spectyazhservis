// Optional read-only breakdown of the imported estimate. Numbers here never
// enter the cost ledger, the Google projection, exports or preview responses.
const orderKey=value=>typeof value==='string'&&value.length<=80?
  value.trim().toUpperCase().replace(/^A(?=\d+$)/,'А'):''
const money=value=>Number.isSafeInteger(value)&&value>=0&&value<=1_000_000_000_000
const sourceDate=value=>typeof value==='string'&&
  /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)&&
  new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value

// Keep ambiguous matches visible, but never choose a first or last duplicate.
function uniqueIndex(rows,keyOf){
  const index=new Map()
  for(const entry of rows){
    const key=keyOf(entry)
    if(key)index.set(key,index.has(key)?null:entry)
  }
  return index
}

function breakdown(entry,order,cost,asOf,materials){
  const [,row,total,weld,paint,assembly,documents,flag]=entry
  const labor=[weld,paint,assembly]
  if(entry.length!==8||!Number.isSafeInteger(row)||row<2||row>10_000_000||
     !money(total)||![0,1].includes(flag)||![...labor,documents].every(x=>x===null||money(x)))return null
  // Blank source components contribute nothing to their existing subtotal,
  // but remain null in the response so they are distinguishable from zeros.
  const laborTotal=labor.reduce((sum,x)=>sum+(x??0),0)
  if(cost.estimated.known!==total||order.estimatedLabor!==laborTotal||
     order.estimatedOther!==(documents??0)||laborTotal+(documents??0)>total)return null
  if(flag===1){
    // One all-inclusive price must not be added a second time as labor.
    const lines=materials.filter(m=>m.orderId===order.id&&m.status!=='cancelled'&&m.importMode!=='actual_only')
    if(laborTotal||documents||lines.length!==1||lines[0].importMode!=='estimate_only'||
       lines[0].status!=='estimate'||lines[0].estimatedAmount!==total)return null
  }
  return {row,asOf,labor,documents,bundle:flag===1}
}

export function attachCostSource(result,raw){
  if(result?.role!=='owner'||result.migration?.status!=='imported'||
     !Array.isArray(result.summary?.costing)||typeof raw!=='string'||!raw||raw.length>500_000)return result
  let config
  try{config=JSON.parse(raw)}catch{return result}
  if(!sourceDate(config?.asOf)||!Array.isArray(config.rows)||config.rows.length>10_000)return result
  const rows=config.rows.filter(Array.isArray)
  const byNumber=uniqueIndex(rows,r=>orderKey(r[0]))
  const byRow=uniqueIndex(rows,r=>r[1])
  const orders=uniqueIndex(result.orders,o=>orderKey(o.number))
  const byId=new Map(result.orders.map(o=>[o.id,o]))
  for(const cost of result.summary.costing){
    const order=byId.get(cost.orderId)
    if(order?.costLines)continue
    const key=orderKey(order?.number)
    if(!key||!byNumber.has(key))continue
    const entry=byNumber.get(key)
    const valid=entry&&byRow.get(entry[1])===entry&&orders.get(key)===order
    cost.source=(valid&&breakdown(entry,order,cost,config.asOf,result.materials))||{mismatch:true}
  }
  return result
}
