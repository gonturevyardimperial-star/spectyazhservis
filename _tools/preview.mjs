// Isolated development preview: in-memory synthetic data, loopback only.
// It never reads production credentials and never calls external services.
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {workspaceRequest} from '../workspace.mjs'
import {seedPreview} from '../workspace-preview.mjs'
import {productionAsset,productionPath} from '../production-asset.mjs'
import {priceReader,pricePath} from '../price-reader.mjs'

const values=new Map()
let version=0
const store={
 async get(k){return structuredClone(values.get(k)?.data??null)},
 async getWithMetadata(k){return structuredClone(values.get(k)??null)},
 async setJSON(k,data,{onlyIfNew,onlyIfMatch}={}){
  if(onlyIfNew&&values.has(k)||onlyIfMatch&&values.get(k)?.etag!==onlyIfMatch)return {modified:false}
  values.set(k,{etag:String(++version),data:structuredClone(data)});return {modified:true}
 }
}
const actors={owner:{id:'demo_owner',name:'Владелец · тест',role:'owner'},manager:{id:'demo_manager',name:'Менеджер · тест',role:'manager'},viewer:{id:'demo_viewer',name:'Наблюдатель · тест',role:'viewer'}}
await seedPreview(store)
const literal=value=>JSON.stringify(value).replaceAll('<','\\u003c')
const server=http.createServer(async(req,res)=>{
 try{
  const origin='http://'+req.headers.host
  const url=new URL(req.url,origin)
  if(url.pathname===productionPath||url.pathname===pricePath){
   if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return}
   if(url.origin!==origin||req.headers.origin&&req.headers.origin!==origin||
      req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site'])){
    res.writeHead(403);res.end();return
   }
   const asset=url.pathname===pricePath?priceReader():productionAsset({preview:true})
   const body=Buffer.from(await asset.arrayBuffer())
   res.writeHead(200,{...Object.fromEntries(asset.headers),'content-length':body.length})
   res.end(req.method==='HEAD'?undefined:body);return
  }
  const theme=['light','dark'].includes(url.searchParams.get('theme'))?url.searchParams.get('theme'):'system'
  const themeQuery=theme==='system'?'':'?theme='+theme
  const role=url.pathname.endsWith('/manager')?'manager':url.pathname.endsWith('/viewer')?'viewer':'owner'
  if(req.method==='GET'&&url.pathname==='/viewport'){
   const width=Number(url.searchParams.get('width'))
   const frameRole=url.searchParams.get('role')||'manager'
   if(![375,390,1280].includes(width)||!Object.hasOwn(actors,frameRole)){res.writeHead(400);res.end('Invalid preview');return}
   const html='<!doctype html><html lang="ru"><meta charset="utf-8"><title>Проверка ширины CRM</title><body style="margin:0;background:#dce1e8"><iframe title="CRM · '+width+' пикселей" src="/'+frameRole+themeQuery+'" style="display:block;width:'+width+'px;height:1100px;border:0;background:#fff"></iframe></body></html>'
   res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(html);return
  }
  if(req.method==='GET'&&['/','/owner','/manager','/viewer','/preview/owner','/preview/manager','/preview/viewer'].includes(url.pathname)){
   let html=readFileSync(new URL(role==='manager'?'../manager.html':'../workspace.html',import.meta.url),'utf8')
    .replace('__WORKSPACE_USER__',()=>literal(actors[role]))
    .replace('__WORKSPACE_CONFIG__',()=>literal({preview:true,legacyAvailable:false,agentAvailable:false,activated:false}))
   if(theme!=='system'){
    // Synthetic preview only: select the existing theme CSS in the served page.
    // Browser QA does not need to mutate the DOM or change the machine theme.
    html=html.replace('<html lang="ru">','<html lang="ru" data-theme="'+theme+'">')
     .replace('@media(prefers-color-scheme:dark)',theme==='dark'?'@media all':'@media not all')
     .replace('</style>',':root{color-scheme:'+theme+'}</style>')
   }
   html=html.replace('<body>','<body><aside style="position:sticky;top:0;z-index:99;background:#ffdc76;color:#172939;padding:9px 18px;font:600 14px/1.5 system-ui;text-align:center">ПРЕДПРОСМОТР · Вымышленные данные · <a href="/owner'+themeQuery+'">Владелец</a> · <a href="/manager'+themeQuery+'">Менеджер</a> · <a href="/viewer'+themeQuery+'">Наблюдатель</a><div style="font-size:12px"><a href="/'+role+'?theme=light">Светлая</a> · <a href="/'+role+'?theme=dark">Тёмная</a> · <a href="/'+role+'">По системе</a></div></aside>')
   res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(html);return
  }
  if(req.method==='POST'&&url.pathname==='/api/workspace'){
   const actor=Object.values(actors).find(x=>x.id===req.headers['x-sts-user'])
   if(!actor){res.writeHead(401);res.end('{}');return}
   let size=0,body=''
   req.setEncoding('utf8')
   for await(const part of req){size+=Buffer.byteLength(part);if(size>6*1024*1024)throw Object.assign(Error(),{status:413});body+=part}
   const request=JSON.parse(body)
   if(request.op==='importLegacy')throw Object.assign(Error(),{status:403})
   const data=await workspaceRequest(store,actor,request)
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));return
  }
  if(req.method==='POST'&&url.pathname==='/api/supply'){
   res.writeHead(503,{'content-type':'application/json'});res.end('{"error":"preview_offline"}');return
  }
  res.writeHead(404);res.end('Not found')
 }catch(error){res.writeHead(error.status||503,{'content-type':'application/json'});res.end(JSON.stringify({error:error.status===409?'conflict':'preview_unavailable'}))}
})
const portFlag=process.argv.indexOf('--port'),hostFlag=process.argv.indexOf('--host')
const previewPort=Number(portFlag>=0?process.argv[portFlag+1]:process.env.PORT)||4173
const previewHost=hostFlag>=0?process.argv[hostFlag+1]:'127.0.0.1'
server.listen(previewPort,previewHost,()=>console.info('Synthetic preview listening on '+previewPort))
