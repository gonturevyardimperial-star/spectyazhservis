import test from 'node:test'
import assert from 'node:assert/strict'
import {WORKSPACE_KEY,workspaceRequest,workspaceView} from '../workspace.mjs'

const owner={id:'fixture_owner',role:'owner'}
const manager={id:'fixture_manager',role:'manager'}
const editor={id:'fixture_editor',role:'editor'}
const viewer={id:'fixture_viewer',role:'viewer'}
const orderId='fixture_paint',otherId='fixture_other'
const part={id:'part_seal',name:'Уплотнитель',quantity:1.275,unit:'м',status:'estimate'}
const newPart={id:'part_bolts',name:'Болт',quantity:8,unit:'шт',status:'ordered'}
const internal={orderId,importMode:'both',estimatedQuantity:2,estimatedUnitPrice:98765,
  unitPrice:76543,note:'Внутреннее примечание',createdBy:owner.id,createdAt:123,internalRef:'private'}
const load={op:'loadOrderMaterials',orderId}
const change=(items,rev=10,nonce='fixture_nonce_'+rev)=>({op:'saveOrderMaterials',rev,nonce,record:{orderId,items}})
const projection=(rev,items)=>({rev,orderId,items})

function fixture(materials=[],extra={}){
  const {scenario}=workspaceView(null,owner)
  const order={id:orderId,clientId:'fixture_client',vehicle:'Тестовый фургон',direction:'paint',
    status:'waiting_parts',completedDate:null,price:2000000,estimatedLabor:50000,actualLabor:50000,
    estimatedOther:0,actualOther:0,materialsComplete:true,costsComplete:true,
    costReview:{items:[],noMaterials:true,by:owner.id,at:1},...extra}
  let state={schema:1,rev:10,scenario,orders:[order,{...order,id:otherId}],clients:[],receipts:[],
    payments:[],proposals:[],materials:structuredClone(materials)}
  let writes=0
  const store={
    async get(key){assert.equal(key,WORKSPACE_KEY);return structuredClone(state)},
    async getWithMetadata(key){return {data:await this.get(key),etag:String(writes)}},
    async setJSON(key,value,options){
      assert.equal(key,WORKSPACE_KEY)
      if(options.onlyIfMatch!==String(writes))return {modified:false}
      writes++
      state=structuredClone(value)
      return {modified:true}
    }
  }
  return {send:(body,user=manager)=>workspaceRequest(store,user,body),
    full:()=>workspaceRequest(store,owner,{op:'load'}),state:()=>structuredClone(state),writes:()=>writes}
}

test('Обе роли видят лишь открытые позиции выбранного заказа, отдельно от общей загрузки',async()=>{
  const archive={...internal,...part,id:'part_archive',importMode:'estimate_only'}
  const linked={...internal,...part,status:'ordered',importMode:'actual_only',sourceEstimateId:archive.id,
    estimatedQuantity:null,estimatedUnitPrice:null}
  const f=fixture([archive,linked,{...internal,...part,id:'part_cancelled',status:'cancelled'},
    {...internal,...newPart,orderId:otherId}])
  for(const user of [manager,editor]){
    assert.deepEqual(await f.send(load,user),projection(10,[{...part,status:'ordered'}]))
    assert.deepEqual(Object.keys(await f.send({op:'load'},user)).sort(),
      ['canEdit','clients','directions','orders','rev','role'])
    await assert.rejects(f.send({op:'upsertMaterial'},user),{status:403})
  }
  for(const user of [owner,viewer]){
    await assert.rejects(f.send(load,user),{status:403})
    await assert.rejects(f.send(change([newPart]),user),{status:403})
  }
  const received={...part,status:'received'}
  assert.deepEqual(await f.send(change([received]),editor),projection(11,[received]))
  const [budget,purchased]=f.state().materials
  assert.deepEqual(budget,archive)
  assert.deepEqual(purchased,{...linked,status:'received',updatedBy:editor.id,updatedAt:purchased.updatedAt})
  assert.equal((await f.full()).summary.costing[0].actual.known,50000+97592)
})

test('Новые позиции без цен видны владельцу, неизвестная сумма не становится нулём',async()=>{
  const f=fixture()
  const received={...part,id:'part_paint',status:'received'}
  const items=[part,newPart,received]
  assert.deepEqual(await f.send(change(items)),projection(11,items))
  const {orders,materials,summary}=await f.full()
  assert.equal(orders[0].costsComplete,false)
  assert.equal(orders[0].costReview.noMaterials,false)
  assert.equal(orders[0].status,'waiting_parts')
  assert.equal(orders[1].costsComplete,true)
  assert.deepEqual(materials.map(m=>m.estimatedQuantity),[part.quantity,newPart.quantity,null])
  for(const m of materials){
    assert.equal(m.unitPrice,null)
    assert.equal(m.estimatedUnitPrice,null)
    assert.equal(m.importMode,'both')
    assert.equal(m.amount,null)
    assert.equal(m.orderId,orderId)
  }
  assert.ok(summary.costing[0].actual.missing.includes('materialPrice:'+received.id))
  assert.equal(summary.costing[0].actual.total,null)
})

test('При архивной смете новые покупки не добавляют второй план, старая отметка о расходах сбрасывается',async()=>{
  const f=fixture([{...internal,...part,importMode:'estimate_only'}],{costReview:undefined})
  const initial=(await f.full()).summary.costing[0].estimated
  assert.deepEqual(await f.send(change([newPart])),projection(11,[newPart]))
  const {orders,materials,summary}=await f.full()
  assert.deepEqual(summary.costing[0].estimated,initial)
  assert.equal(materials[1].importMode,'actual_only')
  assert.equal(materials[1].sourceEstimateId,null)
  assert.equal(materials[1].estimatedQuantity,null)
  assert.equal(materials[1].estimatedUnitPrice,null)
  assert.equal(materials[1].unitPrice,null)
  assert.equal(orders[0].costsComplete,false)
})

test('Допустимые переходы сохраняют внутренние реквизиты, отмена скрывает позицию',async()=>{
  for(const [from,to] of [['estimate','ordered'],['estimate','received'],['estimate','cancelled'],
    ['ordered','received'],['ordered','cancelled']]){
    const f=fixture([{...internal,...part,status:from}])
    const row={...part,status:to}
    const result=projection(11,to==='cancelled'?[]:[row])
    assert.deepEqual(await f.send(change([row])),result)
    assert.deepEqual(await f.send(load),result)
    const saved=f.state().materials[0]
    assert.deepEqual(saved,{...internal,...row,updatedBy:manager.id,updatedAt:saved.updatedAt})
    assert.equal(f.state().orders[0].costsComplete,false)
  }
})

test('Ошибки прав и содержимого второй позиции откатывают весь пакет',async()=>{
  const f=fixture([{...internal,...part,status:'ordered'},
    {...internal,...part,id:'part_archive',importMode:'estimate_only'},
    {...internal,...part,id:'part_other',orderId:otherId},
    {...internal,...part,id:'part_received',status:'received'},
    {...internal,...part,id:'part_cancelled',status:'cancelled'}])
  const before=f.state(),received={...part,status:'received'}
  for(const key of ['unitPrice','estimatedUnitPrice','estimatedQuantity','note','importMode','sourceEstimateId','orderId','createdBy']){
    await assert.rejects(f.send(change([newPart,{...received,[key]:null}])),{status:403})
  }
  for(const patch of [{name:'Другое'},{quantity:3},{unit:'шт'},{id:'part_other'},{id:'part_archive'},{id:'part_cancelled'}])
    await assert.rejects(f.send(change([newPart,{...received,...patch}])),{status:403})
  for(const patch of [{status:'ordered'},{status:'estimate'},{id:'part_received',status:'cancelled'}])
    await assert.rejects(f.send(change([newPart,{...received,...patch}])),{status:409})
  for(const patch of [{quantity:0},{quantity:0.0001},{unit:''},{name:''},{status:'cancelled'},{status:'unknown'}])
    await assert.rejects(f.send(change([received,{...newPart,...patch}])),{status:400})
  await assert.rejects(f.send(change([newPart,newPart])),{status:400})
  await assert.rejects(f.send(change([])),{status:400})
  const many=Array.from({length:51},(_,i)=>({...part,id:'fixture_part_'+i}))
  await assert.rejects(f.send(change(many)),{status:400})
  assert.deepEqual(f.state(),before)
  assert.equal(f.writes(),0)
  const active=(await f.send(load)).items.length
  assert.equal((await f.send(change(many.slice(0,50)))).items.length,active+50)
})

test('Неизвестный и закрытый заказ нельзя изменить, повторы безопасны, устаревшие правки отклоняются',async()=>{
  for(const status of ['completed','cancelled']){
    const f=fixture([],{status,completedDate:status==='completed'?'2032-04-04':null})
    assert.deepEqual(await f.send(load),projection(10,[]))
    await assert.rejects(f.send(change([newPart])),{status:409})
    assert.equal(f.writes(),0)
  }
  const f=fixture(),request=change([newPart]),missing='order_missing'
  await assert.rejects(f.send({...load,orderId:missing}),{status:404})
  await assert.rejects(f.send({...request,record:{orderId:missing,items:[newPart]}}),{status:404})
  const first=projection(11,[newPart])
  assert.deepEqual(await Promise.all([f.send(request),f.send(request)]),[first,first])
  await assert.rejects(f.send(change([part])),{status:409})
  await assert.rejects(f.send(change([part],10,'new_nonce')),{status:409})
  assert.equal(f.writes(),1)
  const second=await f.send(change([{...newPart,status:'received'}],11))
  assert.deepEqual(await f.send(request),second)
  assert.equal(f.writes(),2)
})

test('Уточняемые старые поставки отделены от заявок, а цена владельца не меняет происхождение строки',async()=>{
  const uncertain={...internal,...part,importMode:'actual_only',estimatedQuantity:null,estimatedUnitPrice:null}
  const archive={...internal,...part,id:'part_archive',importMode:'estimate_only'}
  const f=fixture([archive,uncertain])
  const verify={...part,status:'unverified'}
  assert.deepEqual(await f.send(load),projection(10,[verify]))
  const item={...newPart,status:'estimate'}
  assert.deepEqual(await f.send(change([item])),projection(11,[verify,item]))
  const requested=f.state().materials.find(m=>m.id===item.id)
  assert.equal(requested.managerRequest,true)
  assert.equal(requested.importMode,'actual_only')
  const full=await f.send({op:'upsertMaterial',nonce:'fixture_price_nonce',rev:11,record:{
    ...item,orderId,unitPrice:8576,note:'Примечание владельца'
  }},owner)
  assert.equal(full.materials.find(m=>m.id===item.id).managerRequest,true)
  assert.deepEqual(await f.send(load),projection(12,[verify,item]))
  const checked={...part,status:'received'}
  assert.deepEqual(await f.send(change([checked],12)),projection(13,[checked,item]))
  await assert.rejects(f.send(change([{...item,managerRequest:false,status:'ordered'}],13)),{status:403})
  assert.equal(f.state().materials.find(m=>m.id===item.id).unitPrice,8576)
})
