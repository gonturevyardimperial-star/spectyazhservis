import {randomUUID} from 'node:crypto'
import {activeSuppliers,channelOf,channelTag} from './supplier-directory.mjs'
import {WORKSPACE_KEY,readTelegramMaterials} from './workspace.mjs'

// The encrypted inbox has its own CAS revision, independent of order editing.
// Initial requests are stored once in the existing order journal. Their receipts
// below are routing pointers, never exposed as Telegram/MAX identifiers.
const key='business/supplier-chat/v1'
const now=()=>Math.floor(Date.now()/1000)
const items=log=>log?.rows||[]
const exact=(obj,keys)=>Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k))
function check(ok,status=400){
  if(!ok)throw Object.assign(new Error('Supplier chat rejected'),{status})
}
const externalId=(channel,id)=>channel==='max'
  ?typeof id==='string'&&id.length>0&&id.length<=256&&!/[\s\p{Cc}\p{Cf}]/u.test(id)
  :(typeof id==='string'||Number.isSafeInteger(id))&&/^[1-9]\d{0,15}$/.test(id)
const addressMatches=(r,s)=>r?.chat?.type===s.chatType&&
  (typeof r.chat.id==='string'||Number.isSafeInteger(r.chat.id))&&String(r.chat.id)===s.chatId
export function receiptId(result,supplier){
  return addressMatches(result,supplier)&&externalId(channelOf(supplier),result.message_id)?String(result.message_id):null
}
const party=s=>({supplierId:s.id,name:s.name,...channelTag(s)})
const orderNumber=o=>o.number||o.id.slice(0,8).toUpperCase()
const normalize=x=>String(x).toUpperCase().replace(/^A(?=\d)/,'А')
const active=o=>!['completed','cancelled'].includes(o.status)
const sameSupplier=(row,s)=>row.supplierId===s.id&&channelOf(row)===channelOf(s)
const confirmed=row=>row.state==='sent'||row.state==='received'
const stateOf=row=>row.state==='sending'&&now()-row.at>120?'uncertain':row.state
const unread=(row,actor)=>row.direction==='in'&&!row.readBy?.includes(actor)
const visible=(row,actor)=>({
  id:row.id,supplierId:row.supplierId,name:row.name,...channelTag(row),
  at:row.at,text:row.text,state:stateOf(row),direction:row.direction||'out',unread:unread(row,actor)
})
const journal=async(store,orderId)=>items(await store.get('business/material-telegram/v1/'+orderId)).filter(r=>r.state!=='preview')

export async function recordRequest(store,mutate,orderId,draft,providerId){
  await mutate(store,key,log=>{
    const rows=items(log)
    if(rows.some(r=>r.id===draft.id))return
    rows.push({id:draft.id,kind:'material',direction:'out',orderId,supplierId:draft.supplierId,
      ...channelTag(draft),providerId,at:now(),state:'sent'})
    return {rows}
  })
}

// Explicit reply ids only have meaning within one verified supplier chat.
// Never route by "most recent" when more than one order can be meant.
function matchOrder(history,orders,event){
  const known=new Map(orders.map(o=>[o.id,o]))
  if(event.replyId){
    const hits=history.filter(r=>r.providerId===event.replyId&&known.has(r.orderId))
    return hits.length===1?hits[0].orderId:null
  }
  const related=new Set(history.filter(r=>known.has(r.orderId)).map(r=>r.orderId))
  const tags=[...event.text.matchAll(/[№#]\s*([\p{L}\d_-]{1,80})/gu)].map(m=>normalize(m[1]))
  const labels=[...event.text.matchAll(/(?:заказ|заявк)[а-яё]*\s+([\p{L}\d_-]{1,80})/giu)]
    .map(m=>normalize(m[1])).filter(label=>/\d/.test(label))
  const codes=[...event.text.matchAll(/(?:^|[^\p{L}\d])([AА]\d{3,8})(?=$|[^\p{L}\d])/giu)].map(m=>normalize(m[1]))
  const tokens=new Set([...tags,...labels,...codes])
  if(tokens.size){
    const found=orders.filter(o=>tokens.has(normalize(orderNumber(o)))&&related.has(o.id))
    return found.length===1&&tokens.size===1?found[0].id:null
  }
  const open=[...related].filter(id=>active(known.get(id)))
  if(open.length!==1)return null
  const recent=new Set(history.filter(r=>r.at>=event.at-30*86400&&r.at<=event.at+120&&known.has(r.orderId)).map(r=>r.orderId))
  const [id]=recent
  return recent.size===1&&active(known.get(id))?id:null
}

// Old releases did not retain provider ids. Only a quote identical to a
// previously confirmed request for this supplier can stand in for its receipt.
async function legacyQuote(store,supplier,orders,event){
  if(!event.replyId||typeof event.quote!=='string')return null
  const label=/^Здравствуйте! Спецтяжсервис, заявка № ([^\n]+)\n/.exec(event.quote)?.[1]
  const matches=orders.filter(o=>orderNumber(o)===label)
  if(matches.length!==1)return null
  const orderId=matches[0].id
  const sent=await journal(store,orderId)
  return sent.some(r=>r.state==='sent'&&!r.providerId&&sameSupplier(r,supplier)&&r.text===event.quote)?orderId:null
}

export async function incomingSupplier(store,mutate,channel,event){
  if(!event||event.kind!=='text'||!externalId(channel,event.messageId)||!Number.isSafeInteger(event.at)||
    event.at<now()-86400||event.at>now()+120||typeof event.text!=='string')return
  const text=event.text.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim()
  if(!text||text.length>8192||/^\/(?:start|help)(?:\s|@|$)/i.test(text))return
  const supplier=(await activeSuppliers(store)).find(s=>channelOf(s)===channel&&s.chatId===event.chatId&&
    s.chatType===(event.chatType||'private'))
  if(!supplier)return
  const group=supplier.chatType!=='private'
  if(group&&!event.replyId)return
  const orders=(await store.get(WORKSPACE_KEY))?.orders||[]
  const legacy=await legacyQuote(store,supplier,orders,event)
  const id=randomUUID()
  await mutate(store,key,log=>{
    const rows=items(log)
    const thread=rows.filter(r=>sameSupplier(r,supplier))
    if(thread.some(r=>r.direction==='in'&&r.providerId===event.messageId))return
    const history=thread.filter(r=>confirmed(r)&&r.orderId&&(!group||r.direction==='out'))
    const orderId=matchOrder(history,orders,event)||legacy
    if(group&&!orderId)return
    rows.push({id,orderId,...party(supplier),providerId:event.messageId,at:event.at,text,direction:'in',state:'received'})
    return {rows}
  })
}

function summary(rows,actor){
  let unassigned=0
  const totals=new Map()
  for(const row of rows){
    if(!unread(row,actor))continue
    if(!row.orderId){unassigned++;continue}
    totals.set(row.orderId,(totals.get(row.orderId)||0)+1)
  }
  return {orders:[...totals].map(([orderId,unread])=>({orderId,unread})),unassigned}
}
const participants=(rows,orderId)=>rows.filter(r=>r.kind!=='material'&&r.orderId===orderId)
const linked=(rows,s)=>rows.some(r=>confirmed(r)&&sameSupplier(r,s))
async function orderView(store,actor,list,connection){
  const {orderId}=list
  const [log,requests,suppliers]=await Promise.all([store.get(key),journal(store,orderId),activeSuppliers(store)])
  const rows=items(log)
  const timeline=[...requests,...participants(rows,orderId)].sort((a,b)=>a.at-b.at)
  const contacts=new Map()
  for(const row of timeline){
    const supplier=suppliers.find(s=>sameSupplier(row,s))
    const enabled=!!(supplier&&connection(supplier).enabled&&supplier.chatId!==connection(supplier).self&&linked(timeline,supplier))
    contacts.set(row.supplierId,{id:row.supplierId,name:row.name,...channelTag(row),enabled})
  }
  return {active:list.active,suppliers:[...contacts.values()],messages:timeline.map(r=>visible(r,actor)),
    unassigned:rows.filter(r=>!r.orderId&&r.direction==='in').map(r=>visible(r,actor))}
}

export async function supplierChat(store,actor,body,{telegram,max,mutate,authorize,cellSecret}){
  const connection=s=>channelOf(s)==='max'?max:telegram
  const {op,orderId}=body
  if(op==='chatSummary'){
    check(exact(body,['op']))
    return summary(items(await store.get(key)),actor)
  }
  const list=await readTelegramMaterials(store,orderId)
  if(op==='orderChat'){
    check(exact(body,['op','orderId']))
    return orderView(store,actor,list,connection)
  }
  if(op==='readReplies'){
    const {ids}=body
    check(exact(body,['op','orderId','ids'])&&Array.isArray(ids)&&ids.length>0&&ids.length<=200&&ids.every(id=>typeof id==='string'))
    const wanted=new Set(ids)
    await mutate(store,key,log=>{
      const found=items(log).filter(r=>r.orderId===orderId&&r.direction==='in'&&wanted.has(r.id))
      check(found.length===wanted.size,403)
      if(!found.some(r=>unread(r,actor)))return
      for(const row of found)if(unread(row,actor))(row.readBy??=[]).push(actor)
      return log
    })
    return {ok:true}
  }
  check(list.active,409)
  if(op==='assignReply'){
    check(exact(body,['op','orderId','id'])&&typeof body.id==='string')
    await mutate(store,key,log=>{
      const row=items(log).find(r=>r.id===body.id&&r.direction==='in')
      check(row,404)
      if(row.orderId===orderId)return
      check(!row.orderId,409)
      row.orderId=orderId
      row.assignedBy=actor
      return log
    })
    return {ok:true}
  }
  check(op==='sendReply'&&exact(body,['op','orderId','supplierId','nonce','text']))
  const {nonce,supplierId}=body
  check(typeof nonce==='string'&&/^[a-zA-Z0-9_-]{16,80}$/.test(nonce)&&typeof body.text==='string')
  const content=body.text.trim()
  const text='Заказ № '+list.number+'\n\n'+content
  check(content&&content.length<=2500&&!/[\p{Cc}\p{Cf}<>@]|(?:https?:|www\.|t\.me\/|tg:|(?:\+?7|8)[ ()-]*\d{3}[ ()-]*\d{3}[ -]*\d{2}[ -]*\d{2}\b)/iu.test(text.replace(/\n/g,''))&&!cellSecret(text))
  const lookup=log=>items(log).find(r=>r.actor===actor&&r.nonce===nonce)
  const replay=row=>{
    check(row.orderId===orderId&&row.supplierId===supplierId&&row.text===text,409)
    return {state:stateOf(row)}
  }
  const log=await store.get(key)
  const prior=lookup(log)
  if(prior)return replay(prior)
  const find=async()=>(await activeSuppliers(store)).find(s=>s.id===supplierId)
  const supplier=await find()
  check(supplier,403)
  const transport=connection(supplier)
  check(transport.enabled&&supplier.chatId!==transport.self,503)
  check(linked([...participants(items(log),orderId),...await journal(store,orderId)],supplier),403)
  const row={...party(supplier),id:randomUUID(),actor,orderId,text,nonce,direction:'out',state:'sending',at:now()}
  const saved=await mutate(store,key,doc=>{
    if(lookup(doc))return
    const rows=items(doc)
    check(!rows.some(r=>r.actor===actor&&r.supplierId===supplierId&&r.orderId===orderId&&
      r.text===text&&r.state!=='failed'&&r.at>now()-30),409)
    return {rows:[...rows,row]}
  })
  const reservation=lookup(saved)
  if(reservation.id!==row.id)return replay(reservation)
  const finish=async (state,providerId)=>{
    await mutate(store,key,doc=>{
      const current=lookup(doc)
      check(current?.id===row.id&&current.state==='sending',409)
      current.state=state
      if(providerId)current.providerId=providerId
      return doc
    })
    return {state}
  }
  let checked
  try{checked=addressMatches(await transport.invoke({op:'check',chat:supplier.chatId}),supplier)}catch{}
  if(!checked)return finish('failed')
  try{
    const [fresh,activeSupplier]=await Promise.all([readTelegramMaterials(store,orderId),find()])
    check(fresh.active&&fresh.number===list.number&&activeSupplier?.chatId===supplier.chatId&&
      activeSupplier.chatType===supplier.chatType&&channelOf(activeSupplier)===channelOf(supplier),409)
    await authorize()
  }catch(error){
    await finish('failed')
    throw error
  }
  let providerId
  try{
    providerId=receiptId(await transport.invoke({op:'telegram',chat:supplier.chatId,text}),supplier)
  }catch{}
  return finish(providerId?'sent':'uncertain',providerId)
}
