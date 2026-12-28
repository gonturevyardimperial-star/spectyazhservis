import {createHash,randomBytes,scrypt as derive,timingSafeEqual} from 'node:crypto'
import {promisify,isDeepStrictEqual} from 'node:util'
import {applyBoard,validateBoard,publicBoard} from './board.mjs'

const scrypt=promisify(derive)
const token=(n=32)=>randomBytes(n).toString('base64url')
const digest=s=>createHash('sha256').update(s).digest('hex')
const equal=(x,y)=>typeof x==='string' && typeof y==='string' && x.length===y.length &&
  Buffer.byteLength(x)===Buffer.byteLength(y) && timingSafeEqual(Buffer.from(x),Buffer.from(y))
const ts=()=>Math.floor(Date.now()/1000)
const cookie='__Host-sts'
const lifetime=86400*14
const cookieValue=(value='')=>cookie+'='+value+'; Path=/; Max-Age='+(value?lifetime:0)+'; Secure; HttpOnly; SameSite=Lax'
const fail=(status=400)=>{throw Object.assign(new Error('rejected'),{status})}
const check=(v,code=400)=>{if(!v)fail(code)}
const obj=v=>v && typeof v==='object' && !Array.isArray(v)
const shape=(v,keys)=>obj(v)&&Object.keys(v).every(key=>keys.includes(key))
const loginOK=name=>typeof name==='string'&&/^[a-z0-9_-]{3,32}$/.test(name)
const publicUser=({id,name,role})=>({id,name,role})
let hashing=0
const passwordOK=p=>typeof p==='string' && p.length>=12 && p.length<=128 && p.trim().length>=12
const newHash=async(password,salt=token(16))=>{
 check(hashing<4,429)
 hashing++
 try{
 const hash=(await scrypt(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024})).toString('hex')
 return {hash,salt}
 }finally{hashing--}
}
const userSecret=async(name,password,role)=>({name,id:token(15),role,...await newHash(password)})
const baseHeaders={
 'cache-control':'private, no-store, max-age=0, must-revalidate',
 'vary':'Cookie','referrer-policy':'no-referrer','x-frame-options':'DENY','x-content-type-options':'nosniff',
 'permissions-policy':'camera=(), microphone=(), geolocation=()','x-robots-tag':'noindex, nofollow',
 'content-security-policy':"default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'"
}
const json=(value,code=200,extra={})=>new Response(JSON.stringify(value),{status:code,headers:{...baseHeaders,'content-type':'application/json; charset=utf-8',...extra}})
function html(content){
 const nonce=token(18)
 const policy=baseHeaders['content-security-policy'].replace("script-src 'none'", "script-src 'nonce-"+nonce+"'")
 return new Response(content.replace('<script>', '<script nonce="'+nonce+'">'),{headers:{...baseHeaders,'content-type':'text/html; charset=utf-8','content-security-policy':policy}})
}
const asLiteral=data=>JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
const apiErrors={400:'invalid',401:'unauthorized',403:'forbidden',404:'not_found',405:'method',409:'conflict',413:'too_large',429:'limited',503:'unavailable'}
const expired=()=>json({ok:true},200,{'set-cookie':cookieValue(),'clear-site-data':'"cache", "storage"'})
async function readBody(req,limit){
 check((req.headers.get('content-type')||'').split(';')[0].trim()==='application/json')
 check(Number(req.headers.get('content-length')||0)<=limit,413)
 const buf=await req.arrayBuffer()
 check(buf.byteLength<=limit,413)
 let value
 try{value=JSON.parse(new TextDecoder().decode(buf))}catch{fail()}
 check(obj(value));return value
}
async function mutate(store,key,modify){
 for(let attempt=0;attempt<5;attempt++){
   const prev=await store.getWithMetadata(key,{type:'json'})
   const next=await modify(prev?.data??null)
   if(next===undefined)return prev?.data
   const response=await store.setJSON(key,next,prev?{onlyIfMatch:prev.etag}:{onlyIfNew:true})
   if(response.modified)return next
 }
 fail(409)
}
const urlOK=u=>typeof u==='string' && /^https:\/\//.test(u) && u.length<=4096 && !/[\s\\]/.test(u) && !new URL(u).username && !new URL(u).password
const linksOK=list=>Array.isArray(list)&&list.every(row=>Array.isArray(row)&&row.length===2&&typeof row[0]==='string'&&urlOK(row[1]))
function checkResources(r){
 check(shape(r,['docs','sites','chats','tabs','folder'])&&[r.sites,r.chats,r.docs,...r.tabs].every(linksOK)&&urlOK(r.folder))
 check(r.sites.length>=10&&r.chats.length&&r.docs.length>=20&&r.tabs.length===3&&r.tabs[0].length>=5&&r.tabs[1].length>=3&&r.tabs[2].length>=44)
}
const metricKeys='companies today noEmail drafts platform chassis paint tenders leads potential ads photos suppliers purchaseLines repeat purchases unpaid lowStock produced payouts stock orders ready active waiting empty other'.split(' ')
const count=n=>Number.isSafeInteger(n)&&n>=0
function checkSnapshot(v){
 check(shape(v,['at','via','values','catalog','services','agents','specialists','program','model','fast','rerun']) && v.via==='drive' && count(v.at)&&v.at>0&&v.at<=ts()+300)
 check(shape(v.values,[...metricKeys,'telegram','avito'])&&metricKeys.every(k=>Number.isFinite(v.values[k])))
 check(['avito','telegram'].every(k=>v.values[k]==null||count(v.values[k])))
 check(shape(v.catalog,['docs','sites','docsAt','sitesAt','docsError','sitesError'])&&linksOK(v.catalog.docs)&&linksOK(v.catalog.sites))
 check(shape(v.services,['sites','telegram']))
 const sites=v.services.sites||{}, tg=v.services.telegram||{}
 check([sites.ok,sites.total,tg.total].every(x=>x==null||count(x)))
 if(sites.items)check(Array.isArray(sites.items)&&sites.items.every(r=>typeof r.name==='string'&&(r.code==null||count(r.code))&&typeof r.ok==='boolean'))
 check(Array.isArray(v.agents)&&v.agents.length===6&&v.agents.every(a=>obj(a)&&(!a.action||(typeof a.action==='string'&&typeof a.reason==='string'&&count(a.process)&&a.process<56&&a.process%10<7))))
 if(Object.hasOwn(v,'specialists')){
   check(Array.isArray(v.specialists)&&v.specialists.length===5&&v.specialists.every(a=>{
     if(a?.error===true)return shape(a,['error'])
     return shape(a,['title','reason','action','process','at'])&&
       [a.title,a.reason,a.action].every(s=>typeof s==='string'&&s.trim()&&s.length<=150)&&
       count(a.at)&&a.at>0&&a.at<=ts()+300&&count(a.process)&&a.process%10<[7,7,6,7,7,6][Math.floor(a.process/10)]
   }))
 }
 if(Object.hasOwn(v,'program'))checkProgram(v.program,v.values)
 check(typeof v.model==='string'&&v.fast===false&&count(v.rerun))
}
// The service accepts only a bounded numeric program. No expressions, URLs,
// user-provided instructions, credentials or external calls enter a job.
const groupNames=[...metricKeys,'duplicateOrders','duplicateTenders']
const fields=[...metricKeys,'avito','telegram']
const cursor=()=>token(12)
function checkProgram(p,values){
 check(shape(p,['jobs','refs'])&&shape(p.refs,groupNames)&&Array.isArray(p.jobs)&&p.jobs.length===11)
 for(const [key,arr] of Object.entries(p.refs)){
   check(Array.isArray(arr)&&arr.length<=4999&&arr.every((n,i)=>count(n)&&n>=2&&n<=5000&&(!i||n>arr[i-1])))
   if(!key.startsWith('duplicate'))check(arr.length===values[key])
 }
 for(const j of p.jobs){
   check(shape(j,['ops','lists','focus'])&&Array.isArray(j.ops)&&j.ops.length>=1&&j.ops.length<=5)
   check(j.focus===null||count(j.focus)&&j.focus<4)
   check(Array.isArray(j.lists)&&j.lists.length<=3&&j.lists.every(k=>groupNames.includes(k)))
   check(j.ops.every(o=>Array.isArray(o)&&o.length===3&&fields.includes(o[1])&&
     (o[0]==='value'?o[2]==='':['percent','difference'].includes(o[0])&&fields.includes(o[2]))))
 }
}
function calculate(values,ops){
 const valid=x=>Number.isFinite(x)&&x>=0
 return ops.map(([op,a,b])=>{
   const x=values[a],y=values[b]
   if(!valid(x))return null
   if(op==='value')return x
   if(!valid(y)||op==='percent'&&!y||x>y&&op==='percent'||x<y&&op==='difference')return null
   const value=op==='percent'?100*x/y:x-y
   return Number.isFinite(value)?Number(value.toFixed(2)):null
 })
}
const underway=row=>['queued','running','checking'].includes(row.state)
const inProgress=work=>!!work?.rows.some(underway)
function queueWork(snapshot,prior,one=null,manual=false){
 const now=Date.now(),id=cursor()
 const rows=snapshot.program.jobs.map((_,i)=>one===null||one===i?{state:'queued',queued:now}:prior.rows[i])
 return {id,cursor:cursor(),at:snapshot.at,created:now,updated:now,manual,one,rows,
   log:[{i:one,state:'queued',at:now}]}
}
function advanceWork(row){
 const {snapshot:s,activity:w}=row
 const {jobs,refs}=s.program
 const now=Date.now()
 const mark=(i,state)=>{
   const r=w.rows[i]
   r.state=state
   if(!underway(r))r.finished=now
   w.log.push({i,state,at:now})
 }
 // Pipeline one new work item per storage transaction. Each stage persists a
 // checkpoint; an interrupted deploy resumes with the unconsumed jobs.
 const next=w.rows.findIndex(r=>r.state==='queued')
 for(let i=0;i<jobs.length;i++){
   const j=jobs[i],r=w.rows[i]
   if(!underway(r))continue
   try{
     if(r.state==='queued'){
       if(i!==next)continue
       r.started=now
       r.focus=j.focus
       r.metrics=calculate(s.values,j.ops)
       mark(i,'running')
     }else if(r.state==='running'){
       r.lists=j.lists.map(key=>Array.isArray(refs[key])?[...refs[key]]:null)
       mark(i,'checking')
     }else{
       check(s.at===w.at&&isDeepStrictEqual(r.metrics,calculate(s.values,j.ops)))
       check(r.lists.every((ns,k)=>ns===null||isDeepStrictEqual(ns,refs[j.lists[k]])))
       const partial=r.metrics.includes(null)||r.lists.includes(null)||r.focus===null
       mark(i,partial?'partial':'done')
     }
   }catch{mark(i,'failed')}
 }
 w.cursor=cursor()
 w.updated=now
 if(!inProgress(w))w.finished=now
 return row
}
const workers=new WeakMap()
function workerState(store){
 if(!workers.has(store))workers.set(store,{busy:false,listeners:new Set()})
 return workers.get(store)
}
function wakeReaders(store){
 const w=workerState(store)
 for(const resolve of [...w.listeners])resolve()
}
function nextChange(store,ms){
 const bag=workerState(store).listeners
 return new Promise(resolve=>{
   const done=()=>{clearTimeout(timer);bag.delete(done);resolve()}
   const timer=setTimeout(done,ms)
   bag.add(done)
 })
}
function resumeWork(store,work){
 const w=workerState(store)
 if(w.busy||!inProgress(work))return
 w.busy=true
 let failures=0
 const tick=async()=>{
   try{
     const updated=await mutate(store,'panel',p=>inProgress(p?.activity)?advanceWork(p):undefined)
     failures=0
     wakeReaders(store)
     if(!inProgress(updated?.activity)){w.busy=false;return}
   }catch{
     if(++failures>=4){w.busy=false;wakeReaders(store);return}
   }
   // Bound write load on the shared store even when many sessions subscribe.
   setTimeout(tick,failures?1600:950).unref()
 }
 setImmediate(tick)
}
async function readWork(store,since,wait){
 let work=(await store.get('panel'))?.activity
 resumeWork(store,work)
 if(wait&&since&&since===work?.cursor){
   await nextChange(store,12000)
   work=(await store.get('panel'))?.activity
 }
 return work?.cursor===since&&since?{unchanged:true,cursor:since}:{activity:work??null}
}
function view(row,now){
 const {program,...snapshot}=row.snapshot
 return {...snapshot,activity:row.activity??null,now,board:publicBoard(row.board),version:row.version}
}

function loggedIn(auth,session){
 const entry=auth?.sessions?.find(s=>s.key===session&&s.exp>ts())
 return entry&&auth.users.find(u=>u.id===entry.id)
}
async function rate(store,ip){
 const now=ts()
 const key='attempts/'+digest(ip||'unknown').slice(0,20)
 await mutate(store,key,prev=>{
   const newer=(prev||[]).filter(t=>t>now-300)
   check(newer.length<15,429)
   return [...newer,now]
 })
}
export async function serve(req,context,store,config){
 try{
   const {origin,pathname:path}=new URL(req.url)
   check(origin===config.origin,404)
   const document=['/','/index.html','/sidebar','/sidebar/'].includes(path)
   const post=req.method==='POST'
   if(document)check(['GET','HEAD'].includes(req.method),405)
   else{
     check(post,405)
     check(req.headers.get('x-panel')==='sts' && (!req.headers.has('origin')||req.headers.get('origin')===origin) &&
       (!req.headers.has('sec-fetch-site')||req.headers.get('sec-fetch-site')==='same-origin'),403)
   }
   if(path==='/api/setup'||path==='/api/sync'){
     const key=(req.headers.get('authorization')||'').match(/^Bearer ([A-Za-z0-9_-]{32,120})$/)?.[1]
     check(key&&equal(digest(key),path==='/api/setup'?config.setupHash:config.syncHash),403)
     const body=await readBody(req,1900000)
     if(path==='/api/setup'){
       if(body.mode==='revision'||body.mode==='templates'){
         check(await store.get('auth'),409)
         const revision=t=>digest(JSON.stringify(t))
         if(body.mode==='revision'){
           check(shape(body,['mode']))
           const current=await store.get('templates')
           check(current,409)
           return json({revision:revision(current)})
         }
         check(shape(body,['mode','expected','templates']))
         const t=body.templates
         check(shape(t,['login','dashboard','sidebar'])&&['login','dashboard','sidebar'].every(k=>typeof t[k]==='string'))
         check(['dashboard','sidebar'].every(k=>['<script>','</script>','__PANEL_USER__','__PANEL_RESOURCES__','__PANEL_SNAPSHOT__'].every(x=>t[k].split(x).length===2)))
         // Only the reviewed bundle is installable with this release.
         check(revision(t)==='fd9ca2549c17abe2eb4d141ef12b95dc958b5176c8709aa90eb4cac3f0178853',403)
         const saved=await mutate(store,'templates',current=>{
           check(current&&revision(current)===body.expected&&current.login===t.login,409)
           return t
         })
         return json({revision:revision(saved)})
       }
       check(passwordOK(body.password))
       checkResources(body.resources)
       const admin=await userSecret('admin',body.password,'owner')
       check(shape(body.templates,['login','dashboard','sidebar'])&&['login','dashboard','sidebar'].every(k=>typeof body.templates[k]==='string'&&body.templates[k].includes('<script>')))
       check(!await store.get('auth'),409)
       await store.setJSON('templates',body.templates)
       const result=await store.setJSON('auth',{users:[admin],sessions:[],resources:body.resources},{onlyIfNew:true})
       check(result.modified,409)
       return json({ok:true})
     }
     if(body.readWork===true){
       check(shape(body,['readWork']))
       const deadline=Date.now()+20500
       let w=(await store.get('panel'))?.activity
       while(inProgress(w)&&Date.now()<deadline){
         resumeWork(store,w)
         await nextChange(store,1500)
         w=(await store.get('panel'))?.activity
       }
       return json({activity:w??null})
     }
     if(!Object.keys(body).length){
       const row=await store.get('panel',{type:'json'})
       const lastUse=await store.get('used')||0
       return json({at:row?.snapshot.at||0,board:row?.board||null,lastUse,reset:!row&&!(await store.get('auth'))})
     }
     check(shape(body,['base','board','snapshot'])&&Object.hasOwn(body,'base'))
     const board=validateBoard(body.board)
     checkSnapshot(body.snapshot)
     const saved=await mutate(store,'panel',row=>{
       check(body.base===(row?.board.rev??null),409)
       if(row){
         check(board.rev===row.board.rev+1||isDeepStrictEqual(board,row.board),409)
         check(body.snapshot.at>=row.snapshot.at,409)
       }
       const s=body.snapshot
       check(!row?.snapshot.program||s.program,409)
       const same=row?.activity&&row.snapshot.at===s.at&&isDeepStrictEqual(row.snapshot.values,s.values)&&isDeepStrictEqual(row.snapshot.program,s.program)
       const activity=!s.program?null:same?row.activity:queueWork(s)
       return {snapshot:s,board,activity,version:token(18)}
     })
     resumeWork(store,saved.activity);wakeReaders(store)
     return json({ok:true,rev:saved.board.rev})
   }
   const auth=await store.get('auth',{type:'json'})
   const sid=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-sts=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1]
   const session=sid?digest(sid):''
   const user=loggedIn(auth,session)
   if(user)await store.touch()
   if(document){
     const templates=await store.get('templates')
     check(templates,503)
     if(!user)return html(templates.login)
     const row=await store.get('panel',{type:'json'})
     check(row,503)
     resumeWork(store,row.activity)
     const slots={USER:publicUser(user),RESOURCES:auth.resources,SNAPSHOT:view(row,ts())}
     const source=path.startsWith('/sidebar')?templates.sidebar:templates.dashboard
     return html(source.replace(/__PANEL_(USER|RESOURCES|SNAPSHOT)__/g,(_,name)=>asLiteral(slots[name])))
   }
   if(path==='/api/login'){
     check(auth,503)
     const p=await readBody(req,2048)
     await rate(store,context.ip)
     const name=typeof p.name==='string'?p.name.trim().toLowerCase():''
     const candidate=auth.users.find(u=>u.name===name)
     const pass=typeof p.password==='string'&&p.password.length<=128?p.password:''
     const hashed=await newHash(pass,(candidate||auth.users[0]).salt)
     check(candidate&&equal(hashed.hash,candidate.hash),401)
     const id=token()
     await mutate(store,'auth',a=>{
       check(a.users.some(u=>u.id===candidate.id&&u.hash===candidate.hash),401)
       const sessions=a.sessions.filter(s=>s.exp>ts())
       const overflow=sessions.filter(s=>s.id===candidate.id).slice(0,-9)
       a.sessions=sessions.filter(s=>!overflow.includes(s))
       a.sessions.push({key:digest(id),id:candidate.id,exp:ts()+lifetime})
       return a
     })
     return json({ok:true},200,{'set-cookie':cookieValue(id)})
   }
   check(!user||req.headers.get('x-sts-user')===user.id,401)
   if(path==='/api/logout'){
     if(user)await mutate(store,'auth',a=>({...a,sessions:a.sessions.filter(s=>s.key!==session)}))
     return expired()
   }
   check(user,401)
   if(path==='/api/activity'){
     const reply=await readWork(store,req.headers.get('x-since'),true)
     check(loggedIn(await store.get('auth'),session)?.id===user.id,401)
     return json(reply)
   }
   if(path==='/api/run'){
     check(['owner','editor'].includes(user.role),403)
     const p=await readBody(req,1024)
     check(shape(p,['index','cursor'])&&(p.index===null||count(p.index)&&p.index<11)&&typeof p.cursor==='string')
     const saved=await mutate(store,'panel',row=>{
       const w=row?.activity
       check(w&&w.cursor===p.cursor&&!inProgress(w),409)
       check(!w.manual||Date.now()-w.created>=10000,429)
       return {...row,activity:queueWork(row.snapshot,w,p.index,true)}
     })
     resumeWork(store,saved.activity);wakeReaders(store)
     return json({activity:saved.activity})
   }
   if(['/api/live','/api/watch','/api/tasks'].includes(path)){
     if(path==='/api/tasks'){
       check(user.role==='owner'||user.role==='editor',403)
       const p=await readBody(req,65536)
       check(shape(p,['ops']))
       let current
       try{
         const saved=await mutate(store,'panel',row=>{
           check(row,503)
           current=row.board
           const board=applyBoard(current,p.ops)
           return board.rev===current.rev?undefined:{...row,board,version:token(18)}
         })
         return json({board:publicBoard(saved.board)})
       }catch(e){if(e.status===409&&current)return json({error:'conflict',board:publicBoard(current)},409);throw e}
     }
     const row=await store.get('panel',{type:'json'})
     check(row,503)
     if(req.headers.get('x-since')===row.version)return json({unchanged:true,version:row.version,now:ts()})
     return json(view(row,ts()))
   }
   const body=await readBody(req,2048)
   const editAuth=change=>mutate(store,'auth',a=>{
     check(loggedIn(a,session)?.id===user.id,401)
     change(a)
     return a
   })
   if(path==='/api/password'){
     await rate(store,context.ip)
     check(passwordOK(body.newPassword)&&typeof body.password==='string'&&body.password!==body.newPassword)
     check(equal((await newHash(body.password,user.salt)).hash,user.hash),403)
     const hashed=await newHash(body.newPassword)
     await editAuth(a=>{
       Object.assign(a.users.find(u=>u.id===user.id),hashed)
       a.sessions=a.sessions.filter(s=>s.id!==user.id)
     })
     return expired()
   }
   check(user.role==='owner',403)
   if(path==='/api/accounts')return json({users:auth.users.map(publicUser)})
   if(path==='/api/create'){
     const name=typeof body.name==='string'?body.name.toLowerCase().trim():''
     check(loginOK(name)&&['editor','viewer'].includes(body.role))
     const password=token(18)
     const added=await userSecret(name,password,body.role)
     await editAuth(a=>{
       check(a.users.length<31&&!a.users.some(u=>u.name===name),409)
       a.users.push(added)
     })
     return json({name,password})
   }
   if(path==='/api/revoke'){
     await editAuth(a=>{
       check(a.users.some(u=>u.id===body.id&&u.role!=='owner'))
       a.users=a.users.filter(u=>u.id!==body.id)
       a.sessions=a.sessions.filter(s=>s.id!==body.id)
     })
     return json({ok:true})
   }
   fail(404)
 }catch(e){
   const code=Object.hasOwn(apiErrors,e.status)&&Number.isInteger(e.status)?e.status:503
   return json({error:apiErrors[code]},code)
 }
}
