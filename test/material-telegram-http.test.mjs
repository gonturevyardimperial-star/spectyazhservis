import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {serve} from '../panel.mjs'
import {WORKSPACE_KEY,workspaceRequest} from '../workspace.mjs'

const origin='https://portal.example.invalid'
const api='/api/material-telegram'
const orderId='fixture_parts_order'
const chatId='88224114'
const supplierName='Учебный поставщик'
const first='fixture_request_01',second='fixture_request_02'
const digest=value=>createHash('sha256').update(value).digest('hex')
const options={op:'telegramOptions',orderId}
const list={op:'listSuppliers'}
const add={op:'addSupplier',name:supplierName,chat:chatId}
const send=id=>({op:'sendTelegram',orderId,id})
const privateFields=/PRIVATE_|12345876|77123456|88224114|99999888|chatId|chatType|unitPrice|estimatedUnitPrice|inviteLink|username|message_id|hook\.eu1/i

function memoryStore(){
  const rows=new Map()
  let version=0
  return {
    async touch(){},
    async get(key){return structuredClone(rows.get(key)?.data??null)},
    async getWithMetadata(key){return structuredClone(rows.get(key)??null)},
    async setJSON(key,value,{onlyIfNew,onlyIfMatch}={}){
      if((onlyIfNew&&rows.has(key))||(onlyIfMatch&&rows.get(key)?.etag!==onlyIfMatch))return {modified:false}
      rows.set(key,{data:structuredClone(value),etag:String(++version)})
      return {modified:true}
    }
  }
}

async function fixture(t){
  const cfg={telegram:true,self:'99999888',auth:randomBytes(32).toString('hex'),
    url:'https://hook.eu1.make.com/'+'a'.repeat(36)}
  const calls=[],fault={}
  const network=t.mock.method(globalThis,'fetch',async(url,init)=>{
    const body=JSON.parse(init.body)
    calls.push(body)
    assert.equal(url,cfg.url)
    assert.equal(body.auth,cfg.auth)
    assert.equal(init.redirect,'error')
    assert.ok(['check','telegram'].includes(body.op))
    const chat={id:body.chat,type:body.chat.startsWith('-')?'supergroup':'private',
      username:'PRIVATE_contact',first_name:'PRIVATE_contact',title:'PRIVATE_group'}
    if(body.op==='check'&&fault.onCheck)await fault.onCheck()
    if(body.op==='check'&&fault.badCheck)chat.id='88224115'
    if(body.op==='telegram'&&fault.timeout)throw new Error('PRIVATE_gateway_timeout')
    if(body.op==='telegram'&&fault.badReceipt)chat.id='88224115'
    const response=body.op==='telegram'?{chat,message_id:719}:{chat}
    return Response.json({request:body.request,response})
  })
  t.after(()=>assert.equal(network.mock.callCount(),calls.length))
  const secret=randomBytes(24).toString('hex')
  const env=process.env
  process.env={...env,TG_INBOUND_HASH:digest(secret),RESEARCH_CHAT_HASH:digest(cfg.self),TG_SUPPLIER_BOT_USERNAME:'fixture_orders_bot'}
  t.after(()=>{process.env=env})
  const store=memoryStore(),users={},cookies={},sessions=[]
  for(const role of ['owner','manager','editor','viewer']){
    users[role]={id:'fixture_user_'+role,name:'Fixture '+role,role}
    cookies[role]=randomBytes(32).toString('base64url')
    sessions.push({id:users[role].id,key:digest(cookies[role]),exp:Math.floor(Date.now()/1000)+600})
  }
  await store.setJSON('auth',{users:Object.values(users),sessions})
  await store.setJSON('actionConfig',cfg)
  let rev=0
  async function save(op,record){
    const saved=await workspaceRequest(store,users.owner,{op,record,rev,nonce:'fixture_change_'+rev})
    rev=saved.rev
  }
  const client={id:'fixture_client_01',name:'PRIVATE_customer',note:'PRIVATE_comment',phone:'PRIVATE_phone'}
  await save('upsertClient',client)
  const order={id:orderId,direction:'paint',clientId:client.id,vehicle:'PRIVATE_vehicle',
    vin:'PRIVATE_vin',plate:'PRIVATE_plate',workDescription:'PRIVATE_work',status:'in_progress',
    price:12345876,materialsComplete:false,costsComplete:false}
  await save('upsertOrder',order)
  await save('upsertOrder',{...order,id:'fixture_order_other'})
  const part={id:first,orderId,name:'Грунт серый',quantity:1.25,unit:'л',unitPrice:77123456,
    status:'estimate',note:'PRIVATE_unit_note'}
  await save('upsertMaterial',part)
  await save('upsertMaterial',{...part,id:second,name:'Лак прозрачный',quantity:2})
  await save('upsertMaterial',{...part,id:'fixture_received',status:'received'})
  await save('upsertMaterial',{...part,id:'fixture_other_item',orderId:'fixture_order_other'})
  async function post(role,body,status=200,extra={},path=api){
    const headers={'content-type':'application/json'}
    if(path===api)Object.assign(headers,{origin,'x-panel':'sts'})
    if(role)Object.assign(headers,{'x-sts-user':users[role].id,cookie:'__Host-sts='+cookies[role]})
    const req=new Request(origin+path,{method:'POST',headers:{...headers,...extra},body:JSON.stringify(body)})
    const response=await serve(req,{ip:'127.0.0.1'},store,{origin})
    assert.equal(response.status,status,String(role)+' '+(body.op??path))
    assert.match(response.headers.get('cache-control')??'',/no-store/)
    const text=await response.text()
    for(const value of [cfg.auth,cfg.url,secret,...Object.values(cookies)])assert.ok(!text.includes(value))
    if(path===api&&(role!=='owner'||body.op===options.op||status!==200))assert.doesNotMatch(text,privateFields)
    return JSON.parse(text)
  }
  const messages=()=>calls.filter(row=>row.op==='telegram')
  async function prepare(){
    const {suppliers}=await post('owner',add)
    const supplier=suppliers.find(s=>s.name===supplierName)
    assert.equal(supplier.status,'pending')
    assert.deepEqual((await post('manager',options)).suppliers,[])
    const active=await post('owner',{op:'approveSupplier',id:supplier.id})
    assert.equal(active.suppliers.find(row=>row.id===supplier.id).status,'active')
    return {op:'prepareTelegram',supplierId:supplier.id,orderId,itemIds:[first],rev}
  }
  const webhook=(update,key=secret,status=200)=>post(null,update,status,
    {'x-telegram-bot-api-secret-token':key},'/api/telegram-voice')
  return {post,prepare,webhook,calls,messages,fault,store,cfg,part,save}
}

test('Справочник поставщиков меняет только владелец, сотрудникам выдаются имена без адресов и реквизитов',async t=>{
  const f=await fixture(t)
  await f.post(null,options,401)
  await f.post('viewer',options,403)
  await f.post('manager',options,401,{'x-sts-user':'fixture_user_owner'})
  await f.post('owner',add,403,{origin:'https://elsewhere.example.invalid'})
  for(const role of ['manager','editor','viewer']){
    for(const body of [list,add,{op:'inviteSupplier',name:supplierName},
      {op:'approveSupplier',id:first},{op:'removeSupplier',id:first}])await f.post(role,body,403)
  }
  assert.equal(f.calls.length,0)
  await f.post('owner',{...add,chat:f.cfg.self},400)
  f.fault.badCheck=true
  await f.post('owner',add,400)
  f.fault.badCheck=false
  const {supplierId}=await f.prepare()
  assert.ok(f.calls.some(r=>r.op==='check'&&r.chat===chatId))
  const group=await f.post('owner',{...add,name:'Тестовая группа',chat:'-10081816190'})
  const other=group.suppliers.find(s=>s.chatId==='-10081816190')
  assert.equal(other.chatType,'supergroup')
  await f.post('owner',{op:'removeSupplier',id:other.id})
  for(const role of ['manager','editor','owner']){
    const view=await f.post(role,options)
    assert.equal(view.enabled,true)
    assert.deepEqual(view.suppliers,[{id:supplierId,name:supplierName}])
    assert.deepEqual(view.deliveries,[])
  }
  assert.equal(f.messages().length,0)
})

test('Приватная ссылка закрепляет один чат только после проверки вебхука и подтверждения владельца',async t=>{
  const f=await fixture(t)
  const invitation=await f.post('owner',{op:'inviteSupplier',name:supplierName})
  const link=new URL(invitation.inviteLink)
  assert.equal(link.origin,'https://t.me')
  assert.equal(link.pathname,'/fixture_orders_bot')
  const start=link.searchParams.get('start')
  assert.match(start,/^sts_supplier_[A-Za-z0-9_-]{43}$/)
  const id=invitation.suppliers[0].id
  const read=async()=>{
    const directory=await f.post('owner',list)
    assert.ok(!JSON.stringify(directory).includes(start))
    assert.equal(directory.inviteLink,undefined)
    assert.equal(directory.suppliers.length,1)
    return directory.suppliers[0]
  }
  const incoming=(chat,extras={})=>({update_id:77,message:{
    text:'/start '+start,chat:{type:'private',id:Number(chat)},
    from:{id:Number(chat),first_name:'PRIVATE_contact',is_bot:false},
    message_id:25,date:Math.floor(Date.now()/1000),...extras
  }})
  await f.webhook(incoming(chatId),'invalid_fixture_key',403)
  await f.webhook(incoming(chatId,{forward_origin:{type:'user'}}))
  await f.webhook(incoming(chatId,{from:{id:1234,is_bot:false}}))
  await f.webhook(incoming(chatId,{date:1}))
  assert.equal((await read()).status,'invited')
  await f.post('owner',{op:'approveSupplier',id},409)
  await f.webhook(incoming(chatId))
  await f.webhook(incoming('88224115'))
  const pending=await read()
  assert.equal(pending.status,'pending')
  assert.equal(pending.chatId,chatId)
  assert.deepEqual((await f.post('manager',options)).suppliers,[])
  assert.equal(f.calls.length,0)
  await f.post('owner',{op:'approveSupplier',id})
  assert.deepEqual((await f.post('manager',options)).suppliers,[{id,name:supplierName}])
  assert.equal(f.messages().length,0)
})

test('Отправка требует подтверждения неизменённого текста тем же менеджером и не повторяется при гонке',async t=>{
  const f=await fixture(t),draft=await f.prepare()
  const preview=await f.post('manager',draft)
  const parallel=await f.post('editor',{...draft,itemIds:[first,second]})
  assert.deepEqual(preview.supplier,{id:draft.supplierId,name:supplierName})
  assert.match(preview.text,/Грунт серый/)
  assert.match(preview.text,/1[,.]25/)
  assert.doesNotMatch(preview.text,/Лак прозрачный|₽|PRIVATE_|77123456|12345876/)
  const confirm=send(preview.id)
  await f.post('editor',confirm,403)
  await f.post('viewer',confirm,403)
  await f.post('manager',{...draft,text:'Другой текст'},400)
  for(const patch of [{text:'Другой текст'},{chat:'88224115'},{itemIds:[second]},{supplierId:'fixture_fake'}]){
    await f.post('manager',{...confirm,...patch},400)
  }
  assert.equal(f.messages().length,0)
  const before=f.calls.length
  const responses=await Promise.all([f.post('manager',confirm),f.post('manager',confirm)])
  assert.ok(responses.every(r=>['sending','sent'].includes(r.state)))
  assert.equal((await f.post('manager',confirm)).state,'sent')
  await f.post('editor',send(parallel.id),409)
  await f.post('owner',draft,409)
  assert.equal(f.messages().length,1)
  const sent=f.messages()[0]
  assert.ok(f.calls.slice(before,f.calls.indexOf(sent)).some(r=>r.op==='check'&&r.chat===chatId))
  assert.equal(sent.chat,chatId)
  assert.equal(sent.text,preview.text)
  assert.deepEqual(Object.keys(sent).sort(),['auth','chat','op','request','text'])
  const journal=await f.post('editor',options)
  assert.equal(journal.deliveries.length,1)
  assert.equal(journal.deliveries[0].state,'sent')
  assert.deepEqual(journal.deliveries[0].itemIds,[first])
  const source=await f.store.get(WORKSPACE_KEY)
  assert.equal(source.materials.find(row=>row.id===first).status,'estimate')
  assert.equal(source.materials.find(row=>row.id===first).unitPrice,f.part.unitPrice)
})

test('Недоступная позиция, устаревшие данные и удалённый поставщик блокируют подтверждение',async t=>{
  const f=await fixture(t),draft=await f.prepare()
  await f.post('manager',{...draft,rev:draft.rev-1},409)
  for(const id of ['fixture_received','fixture_other_item'])await f.post('manager',{...draft,itemIds:[id]},403)
  const preview=await f.post('editor',draft)
  await f.save('upsertMaterial',{...f.part,quantity:8})
  await f.post('editor',send(preview.id),409)
  const fresh=await f.post('manager',{...draft,rev:(await f.store.get(WORKSPACE_KEY)).rev,itemIds:[second]})
  await f.post('owner',{op:'removeSupplier',id:draft.supplierId})
  await f.post('manager',send(fresh.id),409)
  assert.equal(f.messages().length,0)
})

test('Изменение заказа во время проверки адресата отменяет отправку до вызова Telegram',async t=>{
  const f=await fixture(t),draft=await f.prepare()
  const preview=await f.post('manager',draft)
  f.fault.onCheck=()=>f.save('upsertMaterial',{...f.part,quantity:8})
  await f.post('manager',send(preview.id),409)
  assert.equal(f.messages().length,0)
  assert.equal((await f.post('manager',options)).deliveries[0].state,'failed')
})

test('Отключённый Telegram не вызывает шлюз и не создаёт отправок',async t=>{
  const f=await fixture(t)
  await f.store.setJSON('actionConfig',{...f.cfg,telegram:false})
  assert.equal((await f.post('owner',list)).enabled,false)
  assert.equal((await f.post('manager',options)).enabled,false)
  await f.post('owner',add,503)
  await f.post('manager',{op:'prepareTelegram',orderId,itemIds:[first],rev:0,supplierId:'fixture_supplier'},503)
  assert.equal(f.calls.length,0)
})

test('Чат проверяется ещё раз перед отправкой, несовпадение блокирует сообщение',async t=>{
  const f=await fixture(t),draft=await f.prepare()
  const preview=await f.post('manager',draft)
  f.fault.badCheck=true
  assert.equal((await f.post('manager',send(preview.id))).state,'failed')
  assert.equal(f.messages().length,0)
})

for(const fault of ['timeout','badReceipt']){
  test('Неизвестный результат не приводит к повторной заявке — '+fault,async t=>{
    const f=await fixture(t),draft=await f.prepare()
    const preview=await f.post('manager',draft)
    f.fault[fault]=true
    const body=send(preview.id)
    assert.equal((await f.post('manager',body)).state,'uncertain')
    f.fault[fault]=false
    assert.equal((await f.post('manager',body)).state,'uncertain')
    await f.post('editor',draft,409)
    assert.equal(f.messages().length,1)
    assert.equal((await f.post('manager',options)).deliveries[0].state,'uncertain')
  })
}

test('Менеджер может разделить материалы по поставщикам и запросить одну позицию у разных поставщиков',async t=>{
  const f=await fixture(t),draft=await f.prepare()
  const chat='-10093334444'
  const {suppliers}=await f.post('owner',{op:'addSupplier',name:'Учебная группа',chat})
  const group=suppliers.find(s=>s.chatId===chat)
  await f.post('owner',{op:'approveSupplier',id:group.id})
  const initial=await f.store.get(WORKSPACE_KEY)
  for(const body of [draft,{...draft,itemIds:[second]},{...draft,supplierId:group.id,itemIds:[first,second]}]){
    const preview=await f.post('manager',body)
    const result=await f.post('manager',send(preview.id))
    assert.equal(result.state,'sent')
    assert.equal(result.text,preview.text)
  }
  assert.deepEqual(f.messages().map(s=>s.chat),[chatId,chatId,chat])
  assert.match(f.messages()[2].text,/в этой группе/)
  assert.equal((await f.post('editor',options)).deliveries.length,3)
  assert.deepEqual(await f.store.get(WORKSPACE_KEY),initial)
})

test('Утрата прав в ходе проверки запрещает отправку',async t=>{
  const f=await fixture(t),draft=await f.prepare()
  const preview=await f.post('manager',draft)
  f.fault.onCheck=async()=>{
    const auth=await f.store.get('auth')
    auth.users.find(u=>u.role==='manager').role='viewer'
    await f.store.setJSON('auth',auth)
  }
  await f.post('manager',send(preview.id),401)
  assert.equal(f.messages().length,0)
})

test('В заявку не добавляются служебные строки, неподтверждённые старые материалы или ссылки',async t=>{
  const f=await fixture(t),draft=await f.prepare()
  const ws=await f.store.get(WORKSPACE_KEY)
  const item=ws.materials.find(m=>m.id===first)
  for(const patch of [{importMode:'estimate_only'},{importMode:'actual_only'},{status:'cancelled'},{status:'ordered'}]){
    await f.store.setJSON(WORKSPACE_KEY,{...ws,materials:[{...item,...patch}]})
    await f.post('manager',draft,403)
  }
  for(const name of ['Лист\nДополнительный текст','Сталь https://example.invalid','Уплотнитель @fixture','Деталь +7 900 000 00 00']){
    await f.store.setJSON(WORKSPACE_KEY,{...ws,materials:[{...item,name}]})
    await f.post('manager',draft,400)
  }
  await f.store.setJSON(WORKSPACE_KEY,{...ws,materials:[{...item,importMode:'actual_only',managerRequest:true}]})
  await f.post('manager',draft)
  await f.store.setJSON(WORKSPACE_KEY,{...ws,orders:ws.orders.map(o=>({...o,status:'completed'}))})
  await f.post('manager',draft,409)
  assert.equal(f.messages().length,0)
})
