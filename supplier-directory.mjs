import {createHash,randomBytes} from 'node:crypto'

// Separate from the shared CRM document, previews, exports and staff projections.
const key='business/suppliers/v1'
const now=()=>Math.floor(Date.now()/1000)
const token=n=>randomBytes(n).toString('base64url')
const digest=value=>createHash('sha256').update(value).digest('hex')
const fail=(status=400)=>{throw Object.assign(new Error('rejected'),{status})}
const check=(condition,status)=>{if(!condition)fail(status)}
const shape=(body,keys)=>body&&typeof body==='object'&&!Array.isArray(body)&&
  Object.keys(body).every(field=>keys.includes(field))
const username=value=>typeof value==='string'&&/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(value)
const validId=value=>(typeof value==='string'||Number.isSafeInteger(value))&&
  /^-?[1-9][0-9]{3,15}$/.test(value)&&Number.isSafeInteger(Number(value))
const validSelf=value=>validId(value)&&Number(value)>0
const plain=value=>typeof value==='string'?value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu,' ').replace(/\s+/gu,' ').trim():''
const canonical=name=>name.normalize('NFKC').toLowerCase()

function display(chat){
  const label=plain(chat.type==='private'?chat.first_name:chat.title).slice(0,160)
  const handle=username(chat.username)?'@'+chat.username:''
  return [label,handle].filter(Boolean).join(' · ')||
    (chat.type==='private'?'Личный чат ':'Группа ')+chat.id
}
function rowsOf(data){
  if(data==null)return []
  check(data.schema===1&&Array.isArray(data.suppliers),503)
  const at=now()
  return data.suppliers.filter(row=>row.status!=='invited'||row.expiresAt>at)
}
async function read(store){
  return rowsOf(await store.get(key))
}
async function mutate(store,change){
  // Only local, repeatable changes go inside the compare-and-set loop.
  for(let retry=0;retry<5;retry++){
    const previous=await store.getWithMetadata(key,{type:'json'})
    const rows=rowsOf(previous?.data)
    const suppliers=change(rows)
    if(suppliers===false)return false
    const result=await store.setJSON(key,{schema:1,suppliers},previous?{onlyIfMatch:previous.etag}:{onlyIfNew:true})
    if(result.modified)return suppliers
  }
  fail(409)
}
function project({id,name,chatId,chatType,display,status,expiresAt}){
  return {id,name,chatId,chatType,display,status,...(status==='invited'?{expiresAt}:{})}
}
export async function activeSuppliers(store){
  return (await read(store)).filter(row=>row.status==='active').map(project)
}
function insert(rows,entry){
  check(!rows.some(row=>row.id===entry.id||canonical(row.name)===canonical(entry.name)||
    entry.chatId&&row.chatId===entry.chatId),409)
  return [...rows,entry]
}
function find(rows,id){
  const row=rows.find(item=>item.id===id)
  check(row,404)
  return row
}
async function verify(invoke,chatId,self){
  check(validId(chatId)&&chatId!==String(self))
  let response
  try{response=await invoke({op:'check',chat:chatId})}catch{fail(503)}
  const chat=response?.chat
  check(chat,503)
  check(validId(chat.id)&&String(chat.id)===chatId)
  check(chatId.startsWith('-')?['group','supergroup'].includes(chat.type):chat.type==='private')
  return {chatId,chatType:chat.type,display:display(chat)}
}

// Called only after the account route has authenticated the owner. Invites
// and manual additions both require a separate, explicit owner approval.
export async function directoryRequest(store,body,{enabled,invoke,self,botUsername,canInvite}){
  const ready=enabled===true&&validSelf(self)&&typeof invoke==='function'
  const bot=username(botUsername)?botUsername:''
  const config={enabled:ready,canInvite:ready&&canInvite===true&&!!bot,botUsername:bot}
  const reply=rows=>({...config,suppliers:rows.map(project)})
  const op=body?.op
  if(op==='listSuppliers'){
    check(shape(body,['op']))
    return reply(await read(store))
  }
  if(op==='removeSupplier'||op==='approveSupplier'){
    check(shape(body,['op','id'])&&typeof body.id==='string'&&/^[A-Za-z0-9_-]{20}$/.test(body.id))
    if(op==='removeSupplier'){
      const saved=await mutate(store,rows=>{
        find(rows,body.id)
        return rows.filter(row=>row.id!==body.id)
      })
      return reply(saved)
    }
    check(ready,503)
    const pending=find(await read(store),body.id)
    check(pending.status==='pending',409)
    const verified=await verify(invoke,pending.chatId,self)
    check(verified.chatType===pending.chatType,409)
    const saved=await mutate(store,rows=>{
      const current=find(rows,body.id)
      check(current.status==='pending'&&current.chatId===verified.chatId&&current.chatType===verified.chatType,409)
      return rows.map(row=>row===current?{...row,status:'active'}:row)
    })
    return reply(saved)
  }
  check(op==='addSupplier'||op==='inviteSupplier')
  check(shape(body,op==='addSupplier'?['op','name','chat']:['op','name']))
  check(typeof body.name==='string'&&!/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(body.name))
  const name=plain(body.name)
  check(name&&name.length<=120)
  check(ready,503)
  const id=token(15)
  if(op==='addSupplier'){
    check(validId(body.chat))
    const address=await verify(invoke,String(body.chat),self)
    return reply(await mutate(store,rows=>insert(rows,{id,name,...address,status:'pending'})))
  }
  check(config.canInvite,503)
  const payload='sts_supplier_'+token(32)
  const entry={id,name,chatId:null,chatType:null,display:'',status:'invited',
    expiresAt:now()+86400,inviteHash:digest(payload),bot:bot.toLowerCase()}
  const saved=await mutate(store,rows=>insert(rows,entry))
  return {...reply(saved),inviteLink:'https://t.me/'+bot+'?start='+payload}
}

// The webhook verifies Telegram's secret and the sender before calling us.
// Claiming an invitation neither sends a message nor authorizes delivery.
export async function claimSupplierInvite(store,m,{botUsername,self}){
  if(!username(botUsername)||!validSelf(self)||typeof m?.text!=='string'||
    m.chat?.type!=='private'||!validSelf(m.chat.id)||String(m.chat.id)===String(self)||
    m.from?.is_bot!==false||m.from.id!==m.chat.id||m.forward_origin||m.forward_date||
    m.via_bot||m.sender_chat||m.is_automatic_forward)return false
  const command=/^\/start(?:@([A-Za-z][A-Za-z0-9_]{4,31}))? (sts_supplier_[A-Za-z0-9_-]{43})$/.exec(m.text)
  const bot=botUsername.toLowerCase()
  if(!command||command[1]&&command[1].toLowerCase()!==bot)return false
  const hash=digest(command[2]),chatId=String(m.chat.id)
  const identity=display({type:'private',id:chatId,username:m.from.username||m.chat.username,
    first_name:m.from.first_name||m.chat.first_name})
  const saved=await mutate(store,rows=>{
    const invited=rows.find(row=>row.status==='invited'&&row.inviteHash===hash&&row.bot===bot)
    if(!invited||rows.some(row=>row.chatId===chatId))return false
    const pending={id:invited.id,name:invited.name,chatId,chatType:'private',display:identity,status:'pending'}
    return rows.map(row=>row===invited?pending:row)
  })
  return saved!==false
}
