import {isDeepStrictEqual} from 'node:util'
import {createHash,randomUUID} from 'node:crypto'

// Separate from order revisions and messenger identities. Preview stores
// automatically scope this key to the owner's sample workspace.
const key='business/purchase-book/v1'
const capacity=10000
const check=(condition,status=400)=>{
  if(!condition)throw Object.assign(new Error('Purchase book request rejected'),{status})
}
const shape=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).every(field=>fields.includes(field))
const idOK=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{8,80}$/.test(id)
const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim()
function line(value,limit,required=false){
  check(typeof value==='string'&&value.length<=limit&&!/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value))
  const result=value.trim().replace(/\s+/gu,' ')
  check(!required||!!result)
  return result
}
function vendor(raw,previous){
  check(shape(raw,['id','version','name','contact','phone','email']))
  const optional=(field,limit)=>line(Object.hasOwn(raw,field)?raw[field]:previous?.[field]??'',limit)
  const name=line(raw.name,160,true),contact=optional('contact',160)
  const phone=optional('phone',80),email=optional('email',254)
  if(phone){
    const main=phone.replace(/\s*(?:доб\.?|ext\.?|x)\s*\d{1,8}$/iu,'')
    check(/^\+?[0-9() .-]+$/.test(main)&&/^\d{5,15}$/.test(main.replace(/\D/g,'')))
  }
  check(!email||/^[^\s@<>]+@[^\s@.<>]+(?:\.[^\s@.<>]+)+$/u.test(email))
  return {id:raw.id,version:raw.version+1,name,contact,phone,email}
}
function vendorRef(value){
  if(value===null||value==='')return null
  check(idOK(value))
  return value
}
function quote(raw,previous){
  const name=line(raw.name,240,true),unit=line(raw.unit,24,true)
  const sku=line(Object.hasOwn(raw,'sku')?raw.sku:previous?.sku??'',100)
  const listPrice=Object.hasOwn(raw,'listPrice')?raw.listPrice:previous?.listPrice??null
  check(listPrice===null||Number.isSafeInteger(listPrice)&&listPrice>=0&&listPrice<=1_000_000_000_000)
  return {sku,name,unit,listPrice}
}
function catalogItem(raw,previous,vendors){
  check(shape(raw,['id','version','name','unit','vendorId','sku','listPrice']))
  const vendorId=Object.hasOwn(raw,'vendorId')?vendorRef(raw.vendorId):previous?.vendorId??null
  if(vendorId)check(vendors.some(row=>row.id===vendorId),404)
  return {id:raw.id,version:raw.version+1,vendorId,...quote(raw,previous)}
}
function articleKey({vendorId,sku,name,unit}){
  return JSON.stringify(sku?[vendorId,'sku',normalize(sku)]:[vendorId,'name',normalize(name),normalize(unit)])
}
function bookOf(data){
  if(data==null)return {vendors:[],catalog:[]}
  check(data.schema===1&&Array.isArray(data.vendors)&&Array.isArray(data.catalog),503)
  // Only ordinary address book fields may appear in client responses.
  return {
    vendors:data.vendors.map(({id,version,name,contact,phone,email})=>({id,version,name,contact,phone,email})),
    catalog:data.catalog.map(({id,version,name,unit,vendorId,sku='',listPrice=null})=>
      ({id,version,name,unit,vendorId,sku,listPrice}))
  }
}

function priceList(body){
  const {vendorId,version,rows}=body
  check(shape(body,['op','vendorId','version','rows'])&&idOK(vendorId))
  check(Number.isSafeInteger(version)&&version>0&&version<Number.MAX_SAFE_INTEGER)
  check(Array.isArray(rows)&&rows.length>0)
  check(rows.length<=5000,413)
  const unique=new Map()
  for(const raw of rows){
    check(shape(raw,['sku','name','unit','listPrice']))
    const item={vendorId,...quote(raw)}
    const id=articleKey(item)
    if(unique.has(id))check(isDeepStrictEqual(item,unique.get(id)),409)
    else unique.set(id,item)
  }
  const values=[...unique.values()]
  const hash=createHash('sha256').update(JSON.stringify([vendorId,version,values])).digest('hex')
  return {vendorId,version,values,hash,total:rows.length}
}
function importRows(book,lastImports,input){
  const {vendorId,version,values,hash,total}=input
  const supplier=book.vendors.find(row=>row.id===vendorId)
  check(supplier,404)
  const imported={added:0,updated:0,unchanged:total}
  if(supplier.version===version+1&&lastImports.some(row=>row.vendorId===vendorId&&row.hash===hash))
    return {replay:true,imported}
  check(supplier.version===version,409)
  const index=new Map(book.catalog.filter(row=>row.vendorId===vendorId).map(row=>[articleKey(row),row]))
  for(const item of values){
    const current=index.get(articleKey(item))
    if(!current){
      check(book.catalog.length<capacity,413)
      book.catalog.push({id:randomUUID(),version:1,...item})
      imported.added++
    }else{
      // An empty cell in a supplier file does not erase a previously entered
      // quote. Only an explicit edit can clear the price.
      const updated={...current,...item,listPrice:item.listPrice??current.listPrice}
      if(isDeepStrictEqual(current,updated))continue
      Object.assign(current,updated,{version:current.version+1})
      imported.updated++
    }
    imported.unchanged--
  }
  supplier.version++
  return {imported,lastImports:[...lastImports.filter(row=>row.vendorId!==vendorId),{vendorId,hash}]}
}
export async function purchaseBookRequest(store,body){
  if(body.op==='loadPurchaseBook'){
    check(shape(body,['op']))
    return bookOf(await store.get(key))
  }
  const incoming=body.op==='importPriceList'?priceList(body):null
  const isVendor=body.op==='saveVendor',raw=body.record
  if(!incoming){
    check((isVendor||body.op==='saveCatalogItem')&&shape(body,['op','record']))
    check(idOK(raw?.id)&&Number.isSafeInteger(raw.version)&&raw.version>=0&&raw.version<Number.MAX_SAFE_INTEGER)
  }
  for(let retry=0;retry<5;retry++){
    const before=await store.getWithMetadata(key)
    const book=bookOf(before?.data)
    const lastImports=before?.data.lastImports??[]
    const options=before?{onlyIfMatch:before.etag}:{onlyIfNew:true}
    if(incoming){
      const result=importRows(book,lastImports,incoming)
      const reply={...book,imported:result.imported}
      if(result.replay)return reply
      const saved=await store.setJSON(key,{schema:1,...book,lastImports:result.lastImports},options)
      if(saved.modified)return reply
      continue
    }
    const list=isVendor?book.vendors:book.catalog
    const index=list.findIndex(row=>row.id===raw.id)
    const current=list[index]
    const previous=raw.version>0?current:undefined
    const next=isVendor?vendor(raw,previous):catalogItem(raw,previous,book.vendors)
    // A replay of this exact save returns the current directory. Different
    // changes to the same record must supply its latest version.
    if(isDeepStrictEqual(current,next))return book
    check(raw.version===(current?.version??0),409)
    const identify=isVendor?row=>normalize(row.name):articleKey
    const identity=identify(next)
    check(!list.some(row=>row.id!==next.id&&identify(row)===identity),409)
    if(current)list[index]=next
    else {check(list.length<capacity,413);list.push(next)}
    // Invalidate a price preview even if an item was manually edited before
    // the import reached the server. Moving an item affects both suppliers.
    if(!isVendor){
      for(const row of book.vendors){
        if(row.id===current?.vendorId||row.id===next.vendorId)row.version++
      }
    }
    const saved=await store.setJSON(key,{schema:1,...book,lastImports},options)
    if(saved.modified)return book
  }
  check(false,409)
}

export async function verifyMaterialVendors(store,items){
  const ids=new Set()
  for(const item of items){
    if(!item||!Object.hasOwn(item,'vendorId'))continue
    const id=vendorRef(item.vendorId)
    if(id)ids.add(id)
  }
  if(!ids.size)return
  // Vendor identifiers are immutable. Renaming a contact never invalidates
  // an existing reference, even if it happens during the order transaction.
  const book=bookOf(await store.get(key))
  for(const row of book.vendors)ids.delete(row.id)
  check(ids.size===0,404)
}
export async function exportPurchaseBook(store){
  const data=await store.get(key)
  return data?.vendors?.length||data?.catalog?.length?bookOf(data):null
}
