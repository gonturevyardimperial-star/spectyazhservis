import {randomUUID} from 'node:crypto'
import {activeSuppliers,channelOf,channelTag} from './supplier-directory.mjs'
import {recordRequest,receiptId} from './supplier-chat.mjs'
import {readTelegramMaterials} from './workspace.mjs'

const now=()=>Math.floor(Date.now()/1000)
function check(value,status=400){
  if(!value)throw Object.assign(new Error('Material request rejected'),{status})
}
const exact=(body,keys)=>Object.keys(body).length===keys.length&&keys.every(key=>Object.hasOwn(body,key))
const contact=s=>({id:s.id,name:s.name,...channelTag(s)})
const inProgress=row=>row.state==='sending'&&now()-row.at<120
const blocked=row=>row.state!=='preview'&&row.state!=='failed'
const visible=row=>({
  id:row.id,name:row.name,at:row.at,itemIds:row.itemIds,supplierId:row.supplierId,
  state:row.state==='sending'&&!inProgress(row)?'uncertain':row.state,
  text:row.text,...channelTag(row)
})
const conflict=(rows,draft)=>rows.some(row=>blocked(row)&&channelOf(row)===channelOf(draft)&&row.chatId===draft.chatId&&
  row.itemIds.some(id=>draft.itemIds.includes(id)))
const validChat=(chat,row)=>chat?.type===row.chatType&&
  (typeof chat.id==='string'||Number.isSafeInteger(chat.id))&&String(chat.id)===row.chatId

// All fields are chosen on the server from the saved, non-financial projection.
// Never accept a message, recipient address or unsaved material from a client.
function compose(list,draft,cellSecret){
  check(list.active&&draft.rev===list.rev,409)
  const items=list.items.filter(m=>draft.itemIds.includes(m.id))
  check(items.length===draft.itemIds.length&&items.every(m=>m.status==='estimate'),403)
  const safe=value=>typeof value==='string'&&value.trim()&&
    !/[\p{Cc}\p{Cf}\u2028\u2029<>@]|(?:https?:|www\.|t\.me\/|tg:|(?:\+?7|8)[ ()-]*\d{3}[ ()-]*\d{3}[ -]*\d{2}[ -]*\d{2}\b)/iu.test(value)&&!cellSecret(value)
  check(safe(list.number)&&items.every(m=>safe(m.name)&&safe(m.unit)&&Number.isFinite(m.quantity)&&m.quantity>0))
  const text=[
    'Здравствуйте! Спецтяжсервис, заявка № '+list.number,'',
    ...items.map((m,i)=>(i+1)+'. '+m.name+' — '+m.quantity.toLocaleString('ru-RU')+' '+m.unit),
    '',draft.chatType==='private'
      ?'Пожалуйста, сообщите о наличии и сроках поставки. Нажмите «Ответить» на эту заявку или укажите её номер.'
      :'Пожалуйста, сообщите в этой группе о наличии и сроках поставки. Нажмите «Ответить» на эту заявку.'
  ].join('\n')
  check(text.length<=4000,413)
  return text
}

export async function materialTelegram(store,actor,body,{telegram,max,mutate,authorize,cellSecret}){
  const {op,orderId}=body
  const list=await readTelegramMaterials(store,orderId)
  const key='business/material-telegram/v1/'+orderId
  const enabled=telegram.enabled||max.enabled
  const connection=row=>channelOf(row)==='max'?max:telegram
  const contacts=async()=>(await activeSuppliers(store)).filter(s=>connection(s).enabled&&s.chatId!==connection(s).self)
  if(op==='telegramOptions'){
    check(exact(body,['op','orderId']))
    const log=await store.get(key)
    return {enabled,telegramEnabled:telegram.enabled,maxEnabled:max.enabled,suppliers:(await contacts()).map(contact),
      deliveries:(log?.rows||[]).filter(row=>row.state!=='preview').map(visible).reverse()}
  }
  check(enabled,503)
  if(op==='prepareTelegram'){
    check(exact(body,['op','orderId','rev','supplierId','itemIds']))
    const {itemIds,supplierId,rev}=body
    check(Number.isSafeInteger(rev)&&Array.isArray(itemIds)&&itemIds.length>0&&itemIds.length<=50&&
      itemIds.every(id=>typeof id==='string')&&new Set(itemIds).size===itemIds.length)
    const supplier=(await contacts()).find(s=>s.id===supplierId)
    check(supplier,403)
    const {name,chatId,chatType}=supplier
    const draft={id:randomUUID(),actor,rev,at:now(),state:'preview',supplierId,name,chatId,chatType,itemIds,...channelTag(supplier)}
    draft.text=compose(list,draft,cellSecret)
    await mutate(store,key,log=>{
      const rows=(log?.rows||[]).filter(row=>row.state!=='preview'||now()-row.at<600)
      check(!conflict(rows,draft),409)
      check(rows.filter(row=>row.state==='preview').length<64,429)
      return {rows:[...rows,draft]}
    })
    return {id:draft.id,text:draft.text,supplier:contact(supplier)}
  }
  check(op==='sendTelegram'&&exact(body,['op','orderId','id'])&&typeof body.id==='string')
  const lookup=log=>{
    const row=log?.rows.find(r=>r.id===body.id)
    check(row&&row.actor===actor,403)
    return row
  }
  const draft=lookup(await store.get(key))
  if(draft.state!=='preview')return visible(draft)
  const {invoke}=connection(draft)
  const verify=async current=>{
    check(now()-draft.at<600&&compose(current,draft,cellSecret)===draft.text,409)
    check((await contacts()).some(s=>s.id===draft.supplierId&&s.name===draft.name&&channelOf(s)===channelOf(draft)&&
      s.chatId===draft.chatId&&s.chatType===draft.chatType),409)
    await authorize()
  }
  await verify(list)
  let checked=false
  try{
    const result=await invoke({op:'check',chat:draft.chatId})
    checked=validChat(result.chat,draft)
  }catch{}
  // Commit a durable reservation first. Only the winning CAS caller may send.
  // Never perform an external action in a transaction callback, including on retry.
  let reserved=false
  const saved=await mutate(store,key,log=>{
    reserved=false
    const row=lookup(log)
    if(row.state!=='preview')return
    check(!conflict(log.rows,row),409)
    row.at=now()
    row.state=checked?'sending':'failed'
    reserved=checked
    log.rows=[...log.rows.filter(r=>r!==row),row]
    return log
  })
  if(!reserved)return visible(lookup(saved))
  const finish=async (state,providerId)=>visible(lookup(await mutate(store,key,log=>{
    const row=lookup(log)
    check(row.state==='sending',409)
    row.state=state
    if(providerId)row.providerId=providerId
    row.at=now()
    return log
  })))
  // Re-read after the network round trip, including revocation and session state.
  try{await verify(await readTelegramMaterials(store,orderId))}catch(error){
    await finish('failed')
    throw error
  }
  let providerId
  try{
    const result=await invoke({op:'telegram',chat:draft.chatId,text:draft.text})
    providerId=receiptId(result,draft)
  }catch{}
  if(!providerId)return finish('uncertain')
  // Keep the addressable message id server-side. An inbound reply can arrive
  // immediately, even before the material journal has recorded its receipt.
  await recordRequest(store,mutate,orderId,draft,providerId)
  return finish('sent',providerId)
}
