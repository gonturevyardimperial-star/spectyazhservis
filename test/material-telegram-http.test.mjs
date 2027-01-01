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
  let mid=718
  const network=t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url!==cfg.url&&fault.max)return fault.max(url,init)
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
    const response=body.op==='telegram'?{chat,message_id:++mid}:{chat}
    return Response.json({request:body.request,response})
  })
  t.after(()=>assert.equal(network.mock.callCount(),calls.length+(fault.maxCalls||0)))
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
    if(path===api&&(role!=='owner'||body.op===options.op||status!==200)){
      if(status===200&&['managerSuppliers','inviteContact','confirmContact','cancelContact'].includes(body.op)){
        const view=JSON.parse(text)
        if(body.op==='inviteContact')delete view.inviteLink
        delete view.telegram.botUsername
        delete view.max.botUsername
        assert.doesNotMatch(JSON.stringify(view),privateFields)
      }else assert.doesNotMatch(text,privateFields)
    }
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

const otherId='fixture_order_other'
const summary={op:'chatSummary'}
const chat=(order=orderId)=>({op:'orderChat',orderId:order})
const reply=(supplierId,patch={})=>({op:'sendReply',orderId,supplierId,text:'Какой срок поставки?',
  nonce:randomBytes(18).toString('hex'),...patch})
const incoming=(id,text,replyId,patch={})=>({update_id:id,message:{
  chat:{type:'private',id:Number(chatId)},from:{id:Number(chatId),is_bot:false},
  date:Math.floor(Date.now()/1000),message_id:id,text,
  ...(replyId?{reply_to_message:{message_id:replyId,from:{is_bot:true}}}:{}),...patch}})
async function sentRequest(f,draft){
  const preview=await f.post('manager',draft)
  assert.equal((await f.post('manager',{...send(preview.id),orderId:draft.orderId})).state,'sent')
}
async function withOrders(t){
  const f=await fixture(t),draft=await f.prepare()
  const ws=await f.store.get(WORKSPACE_KEY)
  ws.orders[0].number='А003'
  ws.orders[1].number='А022'
  await f.store.setJSON(WORKSPACE_KEY,ws)
  await sentRequest(f,draft)
  return {...f,draft}
}

test('Прямая переписка, подпись, повтор вебхука и личные отметки о прочтении',async t=>{
  const f=await withOrders(t)
  const before=await f.store.get(WORKSPACE_KEY)
  const update=incoming(803,'Заявка принята, на складе есть')
  await Promise.all([f.webhook(update),f.webhook(update)])
  await f.webhook(incoming(804,undefined,719,{caption:'Срок — два дня',photo:[{file_id:'PRIVATE_file'}]}))
  const {messages,suppliers,unassigned}=await f.post('manager',chat())
  assert.equal(unassigned.length,0)
  assert.equal(suppliers[0].enabled,true)
  assert.deepEqual(messages.map(x=>x.direction),['out','in','in'])
  assert.deepEqual(messages.slice(1).map(x=>x.text),['Заявка принята, на складе есть','Срок — два дня'])
  assert.deepEqual(await f.post('manager',summary),{orders:[{orderId,unread:2}],unassigned:0})
  const read={op:'readReplies',orderId,ids:messages.slice(1).map(m=>m.id)}
  await f.post('manager',{...read,orderId:otherId},403)
  await f.post('manager',read)
  assert.deepEqual((await f.post('manager',summary)).orders,[])
  assert.deepEqual((await f.post('editor',summary)).orders,[{orderId,unread:2}])
  const send=reply(f.draft.supplierId)
  const results=await Promise.all([f.post('manager',send),f.post('manager',send)])
  assert.ok(results.every(x=>['sent','sending'].includes(x.state)))
  assert.equal((await f.post('manager',send)).state,'sent')
  assert.equal(f.messages().length,2)
  assert.equal(f.messages()[1].text,'Заказ № А003\n\nКакой срок поставки?')
  assert.equal(f.messages()[1].chat,chatId)
  await f.post('manager',{...send,text:'Подмена'},409)
  await f.webhook(incoming(805,'Подтверждаю',720))
  const last=(await f.post('manager',chat())).messages.at(-1)
  assert.equal(last.text,'Подтверждаю')
  assert.deepEqual(await f.store.get(WORKSPACE_KEY),before)
})

test('У одного поставщика два заказа. Точный ответ, номер заявки и ручная привязка без угадывания',async t=>{
  const f=await withOrders(t)
  await sentRequest(f,{...f.draft,orderId:otherId,itemIds:['fixture_other_item']})
  await f.webhook(incoming(901,'Отгрузим в пятницу',719))
  await f.webhook(incoming(902,'№ A022 есть на складе'))
  await f.webhook(incoming(903,'Подойдёт?'))
  await f.webhook(incoming(904,'Уточню',777))
  await f.webhook(incoming(905,'По А003 и А022'))
  const a=await f.post('manager',chat()),b=await f.post('manager',chat(otherId))
  assert.equal(a.messages.at(-1).text,'Отгрузим в пятницу')
  assert.equal(b.messages.at(-1).text,'№ A022 есть на складе')
  assert.deepEqual(a.unassigned.map(m=>m.text),['Подойдёт?','Уточню','По А003 и А022'])
  assert.equal((await f.post('manager',summary)).unassigned,3)
  const bind={op:'assignReply',orderId:otherId,id:b.unassigned[0].id}
  await f.post('manager',bind)
  await f.post('editor',{...bind,orderId},409)
  assert.equal((await f.post('manager',chat(otherId))).messages.at(-1).text,'Подойдёт?')
  assert.equal((await f.post('manager',summary)).unassigned,2)
  assert.equal(f.messages().length,2)
})

test('Посторонние, неподписанные, пересланные и групповые сообщения без адресного ответа не попадают в CRM',async t=>{
  const f=await fixture(t)
  const id=-10089891212
  const created=await f.post('owner',{...add,chat:String(id)})
  const supplierId=created.suppliers[0].id
  await f.post('owner',{op:'approveSupplier',id:supplierId})
  const rev=(await f.store.get(WORKSPACE_KEY)).rev
  await sentRequest(f,{op:'prepareTelegram',supplierId,orderId,itemIds:[first],rev})
  const group={chat:{type:'supergroup',id}}
  await f.webhook(incoming(884,'Без подписи',719,group),'invalid',403)
  await f.webhook(incoming(885,'Посторонний чат',719))
  await f.webhook(incoming(886,'Общая переписка',null,group))
  await f.webhook(incoming(887,'Другой бот',76,group))
  await f.webhook(incoming(888,'Переслано',719,{...group,forward_origin:{type:'user'}}))
  await f.webhook(incoming(889,'Бот',719,{...group,from:{id:34567890,is_bot:true}}))
  await f.webhook(incoming(890,'В наличии',719,group))
  const {messages,unassigned}=await f.post('manager',chat())
  assert.equal(messages.length,2)
  assert.equal(messages[1].text,'В наличии')
  assert.equal(unassigned.length,0)
  await f.post('owner',{op:'removeSupplier',id:supplierId})
  await f.webhook(incoming(891,'Больше не активен',719,group))
  const after=await f.post('manager',chat())
  assert.equal(after.suppliers[0].enabled,false)
  assert.equal(after.messages.length,2)
  await f.post('manager',reply(supplierId),403)
})

test('Нет свободной адресации, доступа наблюдателя и отправки при отзыве доступа или ошибке связи',async t=>{
  const f=await withOrders(t)
  const send=reply(f.draft.supplierId)
  for(const payload of [summary,chat(),send,{op:'connectMax',token:'fake-token'},{op:'assignReply',orderId,id:first}]){
    await f.post('viewer',payload,403)
    await f.post(null,payload,401)
    await f.post('manager',payload,403,{origin:'https://other.invalid'})
  }
  await f.post('manager',{op:'connectMax',token:'fake-token'},403)
  await f.post('manager',{...send,chat:'12341234'},400)
  await f.post('manager',{...send,orderId:otherId},403)
  for(const text of ['https://example.invalid',' @contact','Пароль: тест','+7 999 111 22 33','а'.repeat(2501)]){
    await f.post('manager',{...send,text},400)
  }
  f.fault.timeout=true
  assert.equal((await f.post('manager',send)).state,'uncertain')
  assert.equal((await f.post('manager',send)).state,'uncertain')
  f.fault.timeout=false
  f.fault.onCheck=()=>f.post('owner',{op:'removeSupplier',id:f.draft.supplierId})
  await f.post('editor',reply(f.draft.supplierId,{text:'Уточните наличие.'}),409)
  assert.equal(f.messages().length,2)
})


test('Одинаковые имена и числовые ID в Telegram и MAX изолированы во всём пути от приглашения до ответа',async t=>{
  const f=await withOrders(t),token=randomBytes(32).toString('hex')
  const bot=12348978
  let hook,mid=718
  const outbound=[]
  f.fault.maxCalls=0
  f.fault.max=async (url,init)=>{
    f.fault.maxCalls++
    assert.equal(init.redirect,'error')
    assert.equal(init.headers.Authorization,token)
    const endpoint=new URL(url)
    assert.equal(endpoint.origin,'https://platform-api2.max.ru')
    if(endpoint.pathname==='/me')return Response.json({is_bot:true,user_id:bot,username:'test_chat_bot'})
    if(endpoint.pathname==='/subscriptions'){
      if(init.method==='GET')return Response.json({subscriptions:[]})
      hook=JSON.parse(init.body)
      return Response.json({success:true})
    }
    assert.equal(url,'https://platform-api2.max.ru/messages?user_id='+chatId)
    const body=JSON.parse(init.body)
    outbound.push(body)
    return Response.json({message:{recipient:{user_id:Number(chatId),chat_type:'dialog'},body:{...body,mid:String(++mid)}}})
  }
  const link=await f.post('owner',{op:'connectMax',token})
  assert.equal(link.max.enabled,true)
  assert.equal(hook.url,origin+'/api/supplier-max')
  for(const secret of [token,hook.secret])assert.ok(!JSON.stringify(link).includes(secret))
  const invite=await f.post('owner',{op:'inviteSupplier',name:supplierName,channel:'max'})
  assert.equal(invite.suppliers.length,2)
  const url=new URL(invite.inviteLink)
  assert.equal(url.origin,'https://max.ru')
  const postMax=(body,key=hook.secret,status=200)=>f.post(null,{...body,timestamp:Date.now()},status,
    {'x-max-bot-api-secret':key},'/api/supplier-max')
  const user={user_id:Number(chatId),is_bot:false,first_name:'Учебный'}
  const hello={update_type:'bot_started',payload:url.searchParams.get('start'),user}
  await postMax(hello,'bad-token',403)
  await postMax(hello)
  const pending=(await f.post('owner',list)).suppliers.find(s=>s.channel==='max')
  assert.equal(pending.status,'pending')
  assert.equal((await f.post('manager',options)).suppliers.length,1)
  await f.post('owner',{op:'approveSupplier',id:pending.id})
  const choices=(await f.post('manager',options)).suppliers
  assert.equal(choices.length,2)
  const target=choices.find(s=>s.channel==='max')
  assert.equal(target.id,pending.id)
  await sentRequest(f,{...f.draft,supplierId:target.id})
  assert.equal(outbound.length,1)
  const event={update_type:'message_created',message:{sender:user,recipient:{chat_type:'dialog',user_id:bot},
    body:{mid:'answer-test',text:'MAX готово'},link:{type:'reply',message:{mid:'719'}}}}
  await postMax(event)
  await postMax(event)
  await f.webhook(incoming(820,'Telegram готово',719))
  const result=await f.post('manager',chat())
  assert.equal(result.messages.length,4)
  assert.equal(result.messages.find(r=>r.text==='MAX готово').supplierId,target.id)
  assert.equal(result.messages.find(r=>r.text==='Telegram готово').supplierId,f.draft.supplierId)
  assert.equal(result.suppliers.length,2)
  assert.equal((await f.post('editor',reply(target.id))).state,'sent')
  assert.deepEqual(outbound[1],{text:'Заказ № А003\n\nКакой срок поставки?'})
  assert.equal(f.messages().length,1)
  await f.post('owner',{op:'removeSupplier',id:target.id})
  await postMax({...event,message:{...event.message,body:{mid:'next-test',text:'Пропустить'}}})
  assert.equal((await f.post('manager',chat())).messages.length,5)
  await f.post('manager',reply(target.id),403)
})

test('Менеджер сам приглашает, сверяет и подключает поставщика без доступа к управлению чужими контактами',async t=>{
  const f=await fixture(t)
  const book={op:'managerSuppliers'}
  const invite={op:'inviteContact',name:supplierName,channel:'telegram'}
  const rows=async role=>(await f.post(role,book)).suppliers
  await f.post(null,book,401)
  await f.post('viewer',invite,403)
  await f.post('manager',{...invite,initiator:'fixture_user_editor'},400)
  await f.post('manager',{...invite,chat:chatId},400)
  await f.post('manager',{...invite,channel:'max'},503)
  const own=await f.post('manager',invite)
  assert.equal(own.suppliers[0].status,'invited')
  assert.equal(own.telegram.canInvite,true)
  const id=own.suppliers[0].id
  const confirm={op:'confirmContact',id},cancel={op:'cancelContact',id}
  assert.deepEqual(await rows('editor'),[])
  assert.equal((await f.post('owner',list)).suppliers.length,1)
  await f.post('editor',cancel,403)
  await f.post('manager',confirm,409)
  await f.webhook(incoming(1502,'/start '+new URL(own.inviteLink).searchParams.get('start'),null,
    {from:{id:Number(chatId),is_bot:false,first_name:'Тестовый контакт'}}))
  const pending=(await rows('manager'))[0]
  assert.equal(pending.status,'pending')
  assert.equal(pending.display,'Тестовый контакт')
  assert.deepEqual(await rows('editor'),[])
  await f.post('editor',confirm,403)
  await f.post('manager',{...confirm,chat:'88224115'},400)
  assert.equal(f.calls.length,0)
  const result=await f.post('manager',confirm)
  assert.equal(result.suppliers[0].status,'active')
  assert.deepEqual(await rows('editor'),result.suppliers)
  await f.post('manager',cancel,403)
  await f.post('manager',{op:'removeSupplier',id},403)
  const form=await f.post('manager',options)
  assert.equal(form.suppliers[0].id,id)
  assert.equal(f.messages().length,0)
  const rev=(await f.store.get(WORKSPACE_KEY)).rev
  await sentRequest(f,{op:'prepareTelegram',supplierId:id,orderId,itemIds:[first],rev})
  assert.equal(f.messages().length,1)
  const next=await f.post('editor',{...invite,name:'Второй пример'})
  const pendingId=next.suppliers.find(s=>s.status==='invited').id
  await f.post('editor',{op:'cancelContact',id:pendingId})
  assert.equal((await rows('editor')).length,1)
  const ownerOnly=await f.post('owner',{op:'inviteSupplier',name:'Только владелец'})
  const foreign=ownerOnly.suppliers.find(s=>s.status==='invited')
  await f.post('manager',{op:'cancelContact',id:foreign.id},403)
  assert.equal((await rows('manager')).length,1)
})
