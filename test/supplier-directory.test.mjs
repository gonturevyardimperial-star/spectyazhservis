import test from 'node:test'
import assert from 'node:assert/strict'
import {activeSuppliers,claimSupplierInvite,directoryRequest} from '../supplier-directory.mjs'

const self='84511001',botUsername='Test_Parts_Bot'
const address='84511002',group='-10084511003'
const label='Учебный поставщик'
const add={op:'addSupplier',name:label,chat:address}
const invite={op:'inviteSupplier',name:label}
const approve=id=>({op:'approveSupplier',id})
const remove=id=>({op:'removeSupplier',id})
const claimText=link=>'/start '+new URL(link).searchParams.get('start')
function message(text,id=address){
  return {text,chat:{type:'private',id:Number(id)},
    from:{id:Number(id),is_bot:false,username:'Test_Parts',first_name:'Тест'}}
}
function fixture(t){
  const outbound=t.mock.method(globalThis,'fetch',async()=>{throw new Error('Network disabled')})
  t.after(()=>assert.equal(outbound.mock.callCount(),0))
  let state=null,revision=0
  const key='business/suppliers/v1'
  const store={
    async get(k){assert.equal(k,key);return structuredClone(state)},
    async getWithMetadata(k){assert.equal(k,key);return state?{data:structuredClone(state),etag:String(revision)}:null},
    async setJSON(k,data,options){
      assert.equal(k,key)
      if(store.race){const work=store.race;delete store.race;await work()}
      if(state?options.onlyIfMatch!==String(revision):!options.onlyIfNew)return {modified:false}
      state=structuredClone(data)
      revision++
      return {modified:true}
    }
  }
  const calls=[]
  const config={enabled:true,canInvite:true,self,botUsername,async invoke(query){
    calls.push(query)
    assert.equal(query.op,'check')
    return {chat:query.chat===group?{id:Number(group),type:'supergroup',title:'Тестовая группа'}:
      {id:query.chat,type:'private',username:'Test_Parts',first_name:'Тест'}}
  }}
  return {store,calls,raw:()=>JSON.stringify(state),writes:()=>revision,
    request:(body={op:'listSuppliers'},extra={})=>directoryRequest(store,body,{...config,...extra}),
    claim:(m,extra={})=>claimSupplierInvite(store,m,{botUsername,self,...extra})}
}

test('Прямой номер проходит проверку и ждёт отдельного решения владельца',async t=>{
  const f=fixture(t)
  assert.deepEqual(await f.request(),{enabled:true,canInvite:true,botUsername,suppliers:[]})
  const {suppliers:[row]}=await f.request(add)
  assert.deepEqual(row,{id:row.id,status:'pending',name:label,chatId:address,
    chatType:'private',display:'Тест · @Test_Parts'})
  assert.deepEqual(await activeSuppliers(f.store),[])
  const approved=await f.request(approve(row.id))
  assert.deepEqual(approved.suppliers,[{...row,status:'active'}])
  assert.deepEqual(await activeSuppliers(f.store),approved.suppliers)
  assert.deepEqual(f.calls,[{op:'check',chat:address},{op:'check',chat:address}])
  await assert.rejects(f.request(approve(row.id)),{status:409})
  await assert.rejects(f.request({...add,name:'Другое имя'}),{status:409})
  await assert.rejects(f.request({...add,name:label.toUpperCase(),chat:group}),{status:409})
  assert.deepEqual((await f.request(remove(row.id),{enabled:false})).suppliers,[])
  assert.deepEqual(await activeSuppliers(f.store),[])
  await assert.rejects(f.request(remove(row.id)),{status:404})
})

test('Группа закрепляется за числовым ID, проверка Telegram не повторяется в CAS',async t=>{
  const f=fixture(t)
  f.store.race=()=>f.request(invite)
  const added=await f.request({...add,name:'Учебный склад',chat:Number(group)})
  assert.equal(added.suppliers.length,2)
  const [,row]=added.suppliers
  assert.equal(row.chatId,group)
  assert.equal(row.display,'Тестовая группа')
  assert.deepEqual(f.calls,[{op:'check',chat:group}])
  const changeType=async()=>({chat:{id:group,type:'group'}})
  await assert.rejects(f.request(approve(row.id),{invoke:changeType}),{status:409})
  f.store.race=()=>f.request(remove(row.id))
  await assert.rejects(f.request(approve(row.id)),{status:404})
  assert.equal(f.calls.length,2)
  assert.deepEqual(await activeSuppliers(f.store),[])
})

test('Канал, собственный чат, подмена адресата и лишние поля исключены',async t=>{
  const f=fixture(t)
  for(const chat of [self,Number(self),'@Test_Parts','001111','-0',1.25,{},[address],'1234 5678']){
    await assert.rejects(f.request({...add,chat}),{status:400})
  }
  for(const fields of [{name:''},{name:'\n\t'},{name:'а'.repeat(121)},{name:'Тест\nслово'},{status:'active'}])
    await assert.rejects(f.request({...add,...fields}),{status:400})
  assert.equal(f.calls.length,0)
  for(const chat of [{id:group,type:'channel'},{id:group,type:'private'},{id:address,type:'group'},
    {id:group,type:'supergroup'},{id:self,type:'private'}]){
    const body=chat.type==='channel'||chat.id===group&&chat.type==='private'?{...add,chat:group}:add
    await assert.rejects(f.request(body,{invoke:async()=>({chat})}),{status:400})
  }
  await assert.rejects(f.request(add,{invoke:async()=>{throw Error('private upstream details')}}),
    {status:503,message:'rejected'})
  await assert.rejects(f.request(invite,{botUsername:'bad/bot'}),{status:503})
  await assert.rejects(f.request(invite,{canInvite:false}),{status:503})
  await assert.rejects(f.request(add,{enabled:false}),{status:503})
  assert.equal(f.writes(),0)
})

test('Одноразовая ссылка хранится как хеш, привязка требует подтверждения и повторной проверки чата',async t=>{
  const f=fixture(t)
  const created=await f.request(invite)
  const {inviteLink,suppliers:[row]}=created
  assert.match(inviteLink,/^https:\/\/t\.me\/Test_Parts_Bot\?start=sts_supplier_[a-zA-Z0-9_-]{43}$/)
  const text=claimText(inviteLink)
  const secret=text.split('sts_supplier_')[1]
  assert.ok(!f.raw().includes(secret))
  assert.deepEqual(row,{id:row.id,name:label,display:'',status:'invited',chatId:null,chatType:null,expiresAt:row.expiresAt})
  assert.deepEqual(await f.request(),{enabled:true,canInvite:true,botUsername,suppliers:[row]})
  await assert.rejects(f.request(approve(row.id)),{status:409})
  const claimed=await Promise.all([f.claim(message(text)),f.claim(message(text))])
  assert.deepEqual(claimed.sort(),[false,true])
  assert.equal(await f.claim(message(text,'84511007')),false)
  assert.ok(!f.raw().includes('inviteHash'))
  assert.equal(f.calls.length,0)
  const pending=(await f.request()).suppliers[0]
  assert.deepEqual(pending,{id:row.id,name:label,status:'pending',chatId:address,
    display:'Тест · @Test_Parts',chatType:'private'})
  assert.deepEqual(await activeSuppliers(f.store),[])
  await assert.rejects(f.request(approve(row.id),{invoke:async()=>({chat:{id:self,type:'private'}})}),{status:400})
  assert.deepEqual(await activeSuppliers(f.store),[])
  await f.request(approve(row.id))
  assert.deepEqual(f.calls,[{op:'check',chat:address}])
  assert.deepEqual(await activeSuppliers(f.store),[{...pending,status:'active'}])
})

test('Команда привязки проверяет бота, точный текст и личный чат отправителя',async t=>{
  const f=fixture(t)
  const text=claimText((await f.request(invite)).inviteLink)
  for(const bad of [text+' ',text+'\n',text+' extra',text.slice(0,-1),text.replace('/start','/start@OtherBot'),
    text.replace('sts_supplier_','unrelated_'),' '+text,'/start','/help']){
    assert.equal(await f.claim(message(bad)),false)
  }
  for(const extra of [{forward_origin:{}},{from:{id:Number(address),is_bot:true}},
    {from:{id:12345,is_bot:false}},{chat:{type:'group',id:Number(address)}}])
    assert.equal(await f.claim({...message(text),...extra}),false)
  assert.equal(await f.claim(message(text,self)),false)
  assert.equal(await f.claim(message(text),{botUsername:'AnotherBot'}),false)
  assert.equal(f.writes(),1)
  assert.equal(await f.claim(message(text.replace('/start','/start@test_parts_bot'))),true)
  const second=await f.request({...invite,name:'Другой склад'})
  assert.equal(await f.claim(message(claimText(second.inviteLink))),false)
  assert.equal((await f.request()).suppliers[1].status,'invited')
})

test('Через 24 часа или после удаления приглашение использовать нельзя',async t=>{
  const f=fixture(t)
  const issued=1_800_000_000
  let time=issued
  t.mock.method(Date,'now',()=>time*1000)
  const first=await f.request(invite)
  assert.equal(first.suppliers[0].expiresAt,issued+86400)
  time+=86400
  assert.equal(await f.claim(message(claimText(first.inviteLink))),false)
  assert.deepEqual((await f.request()).suppliers,[])
  const second=await f.request(invite)
  await f.request(remove(second.suppliers[0].id))
  assert.equal(await f.claim(message(claimText(second.inviteLink))),false)
  assert.deepEqual(await activeSuppliers(f.store),[])
  assert.equal(f.calls.length,0)
})
