import test from 'node:test'
import assert from 'node:assert/strict'
import {workspaceRequest,workspaceView,WORKSPACE_KEY,readTelegramMaterials} from '../workspace.mjs'
import {scopedPreviewStore} from '../workspace-preview.mjs'

const owner={id:'fixture_owner',role:'owner'},manager={id:'fixture_mgr',role:'manager'}
const editor={id:'fixture_edit',role:'editor'},viewer={id:'fixture_viewer',role:'viewer'}
const bookKey='business/purchase-book/v1',load={op:'loadPurchaseBook'}
const vendorId='fixture_vendor_a',otherId='fixture_vendor_b'
const base={id:vendorId,version:0,name:'Тестовый поставщик'}
const second={id:otherId,version:0,name:'Второй образец'}
const vendor=record=>({op:'saveVendor',record})
const article=record=>({op:'saveCatalogItem',record})
const price=(rows,version=1)=>({op:'importPriceList',vendorId,version,rows})
const quote={sku:'',name:'Условный крепёж',unit:'шт',listPrice:12300}
const item={id:'fixture_catalog_a',version:0,vendorId,...quote}
const orderId='fixture_order_a'
const part={id:'fixture_part_a',name:quote.name,unit:quote.unit,quantity:3,status:'estimate'}
const change=(items,rev=10)=>({op:'saveOrderMaterials',rev,nonce:'fixture_change_'+rev,record:{orderId,items}})

function fixture(){
  const data=new Map()
  let writes=0
  const store={
    async get(key){return structuredClone(data.get(key)?.data??null)},
    async getWithMetadata(key){return structuredClone(data.get(key)??null)},
    async setJSON(key,value,{onlyIfNew,onlyIfMatch}={}){
      if(onlyIfNew&&data.has(key)||onlyIfMatch&&onlyIfMatch!==data.get(key)?.etag)return {modified:false}
      data.set(key,{data:structuredClone(value),etag:String(++writes)})
      return {modified:true}
    }
  }
  return {store,writes:()=>writes,send:(body,user=manager)=>workspaceRequest(store,user,body)}
}
async function withOrder(review=true){
  const f=fixture()
  await f.send(vendor(base))
  await f.send(vendor(second),owner)
  await f.send(article(item))
  const order={id:orderId,clientId:'fixture_client',direction:'paint',status:'waiting_parts',
    price:1000000,estimatedLabor:0,actualLabor:0,estimatedOther:0,actualOther:0,
    materialsComplete:true,costsComplete:true,completedDate:null}
  if(review)order.costReview={items:[],noMaterials:false,by:owner.id,at:1}
  await f.store.setJSON(WORKSPACE_KEY,{schema:1,rev:10,scenario:workspaceView(null,owner).scenario,
    orders:[order],clients:[],receipts:[],payments:[],proposals:[],materials:[{
      ...part,orderId,importMode:'both',estimatedQuantity:3,unitPrice:3100,estimatedUnitPrice:2100,
      note:'Примечание владельца',sourceEstimateId:null}]})
  return f
}

test('Справочник отделён от заказов, деморежима и мессенджеров, входит в экспорт владельца',async()=>{
  const f=fixture(),empty={vendors:[],catalog:[]}
  assert.deepEqual(await f.send(load),empty)
  assert.ok(!('purchaseBook' in (await f.send({op:'export'},owner)).data))
  for(const body of [load,vendor(base),article(item),price([quote])]){
    await assert.rejects(f.send(body,viewer),{status:403})
    await assert.rejects(f.send(body,{id:'stranger',role:'unknown'}),{status:403})
  }
  const created=await f.send(vendor(base),editor)
  assert.deepEqual(created,{vendors:[{...base,version:1,contact:'',phone:'',email:''}],catalog:[]})
  assert.deepEqual(await f.send(vendor(base),owner),created)
  assert.equal(f.writes(),1)
  await f.send(price([quote]),owner)
  const book=await f.send(load)
  assert.deepEqual(await f.send(load,owner),book)
  assert.deepEqual(Object.keys(book.catalog[0]).sort(),['id','listPrice','name','sku','unit','vendorId','version'])
  const data=await f.store.get(bookKey)
  assert.ok(data.lastImports.length)
  assert.equal(await f.store.get(WORKSPACE_KEY),null)
  assert.deepEqual((await f.send({op:'export'},owner)).data.purchaseBook,book)
  await assert.rejects(f.send({op:'export'}),{status:403})
  const preview=scopedPreviewStore(f.store,owner.id)
  assert.deepEqual(await workspaceRequest(preview,manager,load),empty)
  await workspaceRequest(preview,owner,vendor(second))
  assert.deepEqual(await f.send(load),book)
})

test('Проверки контактов, нормализация, защита от дублей и конфликтов при параллельной работе',async()=>{
  const f=fixture()
  for(const fields of [{name:''},{name:'  '},{phone:'test'},{phone:'0000'},{contact:'a\nb'},
    {email:'wrong@example'},{chatId:'1234'},{id:'invalid'},{version:'0'},{unitPrice:3}]){
    await assert.rejects(f.send(vendor({...base,...fields})),{status:400})
  }
  const contact={...base,contact:'Тест',phone:'+7 (000) 000-00-00 доб. 01',email:'parts@example.invalid'}
  await Promise.all([f.send(vendor(contact)),f.send(vendor(second),editor)])
  assert.equal((await f.send(load)).vendors.length,2)
  await assert.rejects(f.send(vendor({...base,id:'fixture_vendor_c',name:'  ТЕСТОВЫЙ   поставщик '})),{status:409})
  const edits=['Поставка 1','Поставка 2'].map(name=>vendor({...base,name,version:1}))
  const results=await Promise.allSettled(edits.map(body=>f.send(body)))
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(results.find(x=>x.status==='rejected').reason.status,409)
  const saved=(await f.send(load)).vendors.find(x=>x.id===vendorId)
  assert.deepEqual(saved,{...contact,name:saved.name,version:2})
  assert.equal(f.writes(),3)
  await assert.rejects(f.send(vendor(base)),{status:409})
})

test('Материал имеет собственную версию, артикул и цену, возможна запись без поставщика',async()=>{
  const f=fixture()
  await assert.rejects(f.send(article(item)),{status:404})
  await f.send(vendor(base))
  await f.send(vendor(second))
  const simple={id:'fixture_any',version:0,name:quote.name,unit:quote.unit}
  assert.deepEqual((await f.send(article(simple))).catalog,[{...simple,version:1,sku:'',vendorId:null,listPrice:null}])
  await f.send(article(item))
  const other={...item,id:'fixture_catalog_b'}
  await assert.rejects(f.send(article({...other,name:quote.name.toLowerCase(),unit:'ШТ'})),{status:409})
  await f.send(article({...other,vendorId:otherId}),owner)
  const withSku={...item,id:'fixture_catalog_c',sku:'A-1'}
  await f.send(article(withSku))
  await assert.rejects(f.send(article({...withSku,id:'fixture_catalog_d',name:'Другой товар',sku:'a-1'})),{status:409})
  const edit={id:withSku.id,version:1,name:'Крепёж М',unit:quote.unit}
  const book=await f.send(article(edit))
  assert.deepEqual(book.catalog.at(-1),{...withSku,version:2,name:edit.name})
  assert.deepEqual(await f.send(article(edit)),book)
  await assert.rejects(f.send(article({...edit,unit:'уп.'})),{status:409})
  const cleared=await f.send(article({...edit,version:2,vendorId:'',sku:'',listPrice:null}))
  assert.deepEqual(cleared.catalog.at(-1),{...edit,version:3,vendorId:null,sku:'',listPrice:null})
  for(const fields of [{unit:''},{name:null},{sku:'s'.repeat(101)},{listPrice:1.5},{listPrice:true},
    {listPrice:-1},{listPrice:1_000_000_000_001},{unitPrice:1},{vendorId:0},{chat:'test'}]){
    await assert.rejects(f.send(article({...other,...fields})),{status:400})
  }
})

test('Ручные материалы принадлежат конкретному поставщику и доступны обеим ролям после обновления прайса',async()=>{
  const f=fixture()
  await f.send(vendor(base))
  await f.send(vendor(second),owner)
  const manual={...item,sku:'М-01',listPrice:null}
  await f.send(article(manual))
  await f.send(article({...manual,id:'fixture_other_item',vendorId:otherId,listPrice:0}),owner)
  await f.send(article({...item,id:'fixture_extra',name:'Ручная позиция'}))
  const list=await f.send(load,owner)
  assert.deepEqual(list,await f.send(load))
  assert.deepEqual(list.catalog.map(r=>[r.vendorId,r.listPrice]),[[vendorId,null],[otherId,0],[vendorId,item.listPrice]])
  const file=price([{...quote,sku:'М-01',listPrice:27500}],list.vendors.find(v=>v.id===vendorId).version)
  const result=await f.send(file)
  assert.deepEqual(result.imported,{added:0,updated:1,unchanged:0})
  const saved=await f.send(load)
  assert.equal(saved.catalog[0].id,manual.id)
  assert.equal(saved.catalog[0].listPrice,27500)
  assert.deepEqual(saved.catalog.slice(1),list.catalog.slice(1))
  assert.equal(await f.store.get(WORKSPACE_KEY),null)
})

test('Прайс обновляется по артикулу или названию с единицей, пустая ячейка не стирает ручную цену',async()=>{
  const f=fixture()
  await f.send(vendor(base))
  await f.send(article(item))
  const manual={...item,id:'fixture_manual',name:'Ручная позиция'}
  await f.send(article(manual))
  const a={...quote,sku:'A-01',listPrice:1200},b={...quote,sku:'B-02',listPrice:0}
  const first=price([a,b,a,{...quote,listPrice:null}],3)
  const result=await f.send(first,editor)
  assert.deepEqual(result.imported,{added:2,updated:0,unchanged:2})
  assert.equal(result.vendors[0].version,4)
  assert.deepEqual(result.catalog.slice(0,2),[item,manual].map(row=>({...row,version:1})))
  let writes=f.writes()
  const repeated=await f.send(first)
  assert.deepEqual(repeated,{...result,imported:{added:0,updated:0,unchanged:4}})
  assert.equal(f.writes(),writes)
  await assert.rejects(f.send(price([b])),{status:409})
  const next=await f.send(price([{...a,name:'Деталь',unit:'уп.',listPrice:null},{...quote,listPrice:100},b],4))
  assert.deepEqual(next.imported,{added:0,updated:2,unchanged:1})
  assert.deepEqual(next.catalog[2],{...result.catalog[2],version:2,name:'Деталь',unit:'уп.'})
  assert.deepEqual(next.catalog[0],{...item,version:2,listPrice:100})
  assert.equal(next.vendors[0].version,5)
  await assert.rejects(f.send(article({...item,version:1,listPrice:500})),{status:409})
  assert.deepEqual((await f.send(price([b,b],5))).imported,{added:0,updated:0,unchanged:2})
  assert.equal((await f.send(load)).catalog.length,4)
})

test('Загрузка прайса целиком отклоняется при плохой строке, конфликте, превышении размера или смене версии',async()=>{
  const f=fixture()
  await assert.rejects(f.send(price([quote])),{status:404})
  await f.send(vendor(base))
  for(const bad of [{listPrice:'20'},{listPrice:-3},{name:''},{unit:' '},{sku:4},{unitPrice:4},{id:'forbidden'}]){
    await assert.rejects(f.send(price([quote,{...quote,...bad}])),{status:400})
  }
  await assert.rejects(f.send(price([])),{status:400})
  await assert.rejects(f.send(price(Array(5001).fill(quote))),{status:413})
  await assert.rejects(f.send(price([quote,{...quote,listPrice:22}])),{status:409})
  assert.equal(f.writes(),1)
  const rows=Array.from({length:5000},(_,i)=>({...quote,sku:'item-'+i}))
  const result=await f.send(price(rows))
  assert.deepEqual(result.imported,{added:5000,updated:0,unchanged:0})
  assert.equal(f.writes(),2)
  const file=price([{...rows[0],listPrice:22}],2)
  const results=await Promise.allSettled([f.send(file),f.send(price([quote],2),owner)])
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(results.find(x=>x.status==='rejected').reason.status,409)
  assert.equal(f.writes(),3)
})

test('Параллельное ручное исправление цены прерывает весь импорт без потери исправления',async()=>{
  const f=fixture()
  await f.send(vendor(base))
  await f.send(article(item))
  const save=f.store.setJSON
  f.store.setJSON=async(...args)=>{
    f.store.setJSON=save
    await f.send(article({...item,version:1,listPrice:500}),owner)
    return save(...args)
  }
  const stale=price([{...quote,listPrice:600},{...quote,sku:'NEW'}],2)
  await assert.rejects(f.send(stale),{status:409})
  await assert.rejects(f.send(stale),{status:409})
  const book=await f.send(load)
  assert.deepEqual(book.catalog,[{...item,version:2,listPrice:500}])
  assert.equal(book.vendors[0].version,3)
  assert.equal(f.writes(),3)
})

test('Смена поставщика заявки сохраняет цены и сверку, изменение статуса вновь открывает сверку',async()=>{
  for(const review of [true,false]){
    const f=await withOrder(review)
    const row={...part,vendorId}
    const attached={rev:11,orderId,items:[row]}
    assert.deepEqual(await f.send(change([row])),attached)
    assert.deepEqual(await f.send(change([row])),attached)
    assert.deepEqual(await f.send({op:'loadOrderMaterials',orderId},editor),attached)
    assert.deepEqual((await readTelegramMaterials(f.store,orderId)).items,[part])
    assert.equal((await f.send({op:'load'})).rev,11)
    assert.deepEqual((await f.send(change([{...part,vendorId:otherId}],11))).items,[{...part,vendorId:otherId}])
    assert.deepEqual((await f.send(change([{...part,vendorId:null}],12))).items,[part])
    let state=await f.store.get(WORKSPACE_KEY)
    assert.equal(state.orders[0].costsComplete,true)
    assert.equal(state.materials[0].unitPrice,3100)
    assert.equal(state.materials[0].estimatedUnitPrice,2100)
    assert.equal(state.materials[0].note,'Примечание владельца')
    const ordered={...row,status:'ordered'}
    assert.deepEqual((await f.send(change([ordered],13))).items,[ordered])
    assert.equal((await f.store.get(WORKSPACE_KEY)).orders[0].costsComplete,false)
    await f.send(change([{...ordered,vendorId:otherId}],14))
    const received={...part,status:'received'}
    assert.deepEqual((await f.send(change([received],15))).items,[{...received,vendorId:otherId}])
    await assert.rejects(f.send(change([{...received,vendorId}],16)),{status:409})
    await assert.rejects(f.send(change([{...received,vendorId:''}],16)),{status:409})
  }
})

test('Привязка проверяет справочник, цена прайса не переносится в заказ, частичные изменения исключены',async()=>{
  const f=await withOrder()
  const added={...part,id:'fixture_part_b',vendorId}
  await assert.rejects(f.send(change([added,{...part,vendorId:'missing_vendor'}])),{status:404})
  await assert.rejects(f.send(change([{...added,vendorId:123}])),{status:400})
  for(const fields of [{catalogId:item.id},{listPrice:12300},{unitPrice:12300},{sku:'tag'}]){
    await assert.rejects(f.send(change([{...added,...fields}])),{status:403})
  }
  assert.equal((await f.store.get(WORKSPACE_KEY)).materials.length,1)
  assert.deepEqual((await f.send(change([added]))).items,[part,added])
  const material=(await f.store.get(WORKSPACE_KEY)).materials[1]
  assert.equal(material.unitPrice,null)
  assert.equal(material.estimatedUnitPrice,null)
  assert.equal(material.vendorId,vendorId)
  assert.ok(!('listPrice' in material))
  assert.ok(!('catalogId' in material))
})

test('У владельца поставщик задаётся, сохраняется при старом формате и снимается без потери реквизитов',async()=>{
  const f=await withOrder()
  const upsert=(fields,rev=10)=>f.send({op:'upsertMaterial',rev,nonce:'fixture_save_'+rev,
    record:{...part,orderId,...fields}},owner)
  await assert.rejects(upsert({vendorId:'missing_vendor'}),{status:404})
  await assert.rejects(upsert({vendorId,listPrice:12300}),{status:400})
  const bound=await upsert({vendorId})
  assert.equal(bound.materials[0].vendorId,vendorId)
  assert.equal(bound.materials[0].unitPrice,3100)
  assert.equal(bound.materials[0].note,'Примечание владельца')
  assert.equal(bound.orders[0].costsComplete,true)
  const edited=await upsert({unitPrice:6500,note:'Обновление'},11)
  assert.equal(edited.materials[0].vendorId,vendorId)
  const cleared=await upsert({vendorId:''},12)
  assert.equal(cleared.materials[0].unitPrice,6500)
  assert.ok(!('vendorId' in cleared.materials[0]))
  assert.deepEqual((await f.send({op:'loadOrderMaterials',orderId})).items,[part])
})
