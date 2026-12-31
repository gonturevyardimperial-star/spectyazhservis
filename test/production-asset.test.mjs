import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {DIRECTIONS} from '../workspace.mjs'
import {serve} from '../panel.mjs'
import {productionAsset,productionPath} from '../production-asset.mjs'

const origin='https://portal.example.invalid'
const request=(path=productionPath,options={})=>serve(new Request(new URL(path,origin),options),{},null,{origin})

test('Скрипт производственного цеха загружается без сессии, данных CRM и внешнего кода',async()=>{
  assert.equal(productionPath,'/assets/production.js')
  const response=await request(productionPath,{headers:{origin,'sec-fetch-site':'same-origin'}})
  assert.equal(response.status,200)
  assert.equal(response.headers.get('content-type'),'text/javascript; charset=utf-8')
  assert.equal(response.headers.get('x-content-type-options'),'nosniff')
  assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin')
  assert.equal(response.headers.get('set-cookie'),null)
  assert.match(response.headers.get('content-security-policy'),/script-src 'none'/)
  const code=await response.text()
  assert.match(code,/The MIT License/)
  assert.match(code,/Permission is hereby granted/)
  const window={}
  runInNewContext(code,{window,AbortController},{timeout:3000,contextCodeGeneration:{strings:false,wasm:false}})
  assert.equal(typeof window.createProductionScene,'function')
  assert.equal(window.THREE,undefined)
  const head=await request(productionPath,{method:'HEAD'})
  assert.equal(head.status,200)
  assert.equal(head.headers.get('content-type'),response.headers.get('content-type'))
  const preview=productionAsset({preview:true})
  assert.equal(preview.headers.get('cache-control'),'no-store')
  assert.ok(await preview.text()===code)
})

test('Только точный путь скрипта и запросы с разрешённого источника',async()=>{
  for(const path of ['/assets/production.js/','/assets/production.mjs','/production.js','/assets/production.js.map']){
    const response=await request(path)
    assert.ok(response.status===404||response.status===405)
  }
  assert.equal((await request('https://different.example.invalid'+productionPath)).status,404)
  assert.equal((await request(productionPath,{method:'POST'})).status,405)
  assert.equal((await request(productionPath,{headers:{origin:'https://different.example.invalid'}})).status,403)
  assert.equal((await request(productionPath,{headers:{'sec-fetch-site':'cross-site'}})).status,403)
})

async function workshopHarness(){
  let next=null,pixels=null,now=100
  const context={
    fillText(){},fillRect(){},createRadialGradient(){return {addColorStop(){}}},
    getImageData(x,y,w,h){return this.createImageData(w,h)},
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
    putImageData(image){pixels=Buffer.from(image.data)}
  }
  const listeners={}
  const canvas=()=>({
    clientWidth:320,clientHeight:180,getContext:type=>type==='2d'?context:null,
    addEventListener(name,fn){listeners[name]=fn},setPointerCapture(){},
    getBoundingClientRect(){return {width:320,height:180,left:12,top:50}}
  })
  const pointer=(type,x,y)=>listeners['pointer'+type]({isPrimary:true,button:0,clientX:12+x*320,clientY:50+y*180})
  class Observer {observe(){} disconnect(){}}
  const window={matchMedia:()=>({matches:true})}
  const code=await productionAsset().text()
  runInNewContext(code,{
    window,document:{createElement:canvas,addEventListener(){}},AbortController,
    ResizeObserver:Observer,IntersectionObserver:Observer,
    requestAnimationFrame(fn){assert.equal(next,null);next=fn;return 1},
    cancelAnimationFrame(){next=null}
  },{timeout:3000,contextCodeGeneration:{strings:false,wasm:false}})
  function step(){
    const draw=next
    next=null
    draw(now+=100)
    assert.ok(pixels.some(value=>value!==0))
    return pixels
  }
  return {create:(direction,onSelect,onProject)=>window.createProductionScene(canvas(),{direction,onSelect,onProject}),pointer,step,get next(){return next}}
}

test('Без WebGL модель рисует пять ракурсов, учитывает паузу и прекращает работу вне раздела',async()=>{
  const harness=await workshopHarness(),scene=harness.create(),step=harness.step
  assert.equal(scene.simplified,true)
  assert.equal(scene.playing,false)
  assert.equal(harness.next,null)
  scene.active(true)
  const frames=[]
  for(const name of ['all','truck','weld','crane','lift']){
    scene.select(name)
    const snapshot=step()
    assert.equal(harness.next,null)
    assert.ok(!frames.some(previous=>previous.equals(snapshot)))
    frames.push(snapshot)
  }
  scene.setPlaying(true)
  const first=step()
  assert.ok(!first.equals(step()))
  scene.active(false)
  assert.equal(harness.next,null)
  scene.active(true)
  scene.setPlaying(false)
  const paused=step()
  assert.equal(harness.next,null)
  scene.rotate(.3,.12)
  assert.ok(!paused.equals(step()))
  scene.dispose()
  assert.equal(harness.next,null)
})

test('Общая сцена и все направления CRM имеют прямую ссылку, разные 3D-модели и рабочие кнопки камеры',async()=>{
  const html=readFileSync(new URL('../workspace.html',import.meta.url),'utf8')
  const definitions=html.slice(html.indexOf('const floorCatalog='),html.indexOf('let floorDirection='))
  const {catalog,route}=runInNewContext(definitions+';({catalog:floorCatalog,route:floorRoute})')
  const options=[{id:'site'},{id:'welding'},...DIRECTIONS,{id:'fleet'}]
  assert.deepEqual(Object.keys(catalog),options.map(d=>d.id))
  assert.equal(route('#production/site'),'site')
  assert.equal(route('#production/parking'),'site')
  assert.equal(route('#production'),'platforms')
  assert.equal(route('#production/constructor'),null)
  assert.equal(route('#production/paint/other'),null)
  const harness=await workshopHarness(),scene=harness.create('paint')
  const frames=[]
  scene.active(true)
  for(const {id} of options){
    const link='#production/'+id
    assert.equal(route(link),id)
    assert.equal(scene.setDirection(id),true)
    assert.equal(scene.direction,id)
    assert.equal(scene.playing,false)
    if(id==='welding')scene.setOccupancy([2,1,2,0],3)
    const keys=Object.keys(catalog[id].cameras)
    assert.deepEqual(Array.from(scene.cameras),keys)
    assert.ok(keys.length>=4)
    for(const key of keys){
      scene.select(key)
      const frame=harness.step()
      assert.ok(!frames.some(previous=>previous.equals(frame)),id+' / '+key)
      frames.push(frame)
    }
    scene.select('all')
    scene.setPlaying(true)
    const start=harness.step()
    assert.ok(!harness.step().equals(start),'Анимация '+id)
    scene.setPlaying(false)
    harness.step()
  }
  assert.equal(scene.setDirection('unknown'),false)
  assert.equal(scene.direction,'fleet')
  scene.dispose()
  assert.equal(harness.next,null)
})

test('Панорама различает все участки, фон и поворот камеры',async()=>{
  const {create,pointer,step}=await workshopHarness(),hits=[]
  const scene=create('site',id=>hits.push(id))
  scene.active(true)
  step()
  const areas=[
    ['paint',.25,.24],['welding',.48,.24],['pneuma',.74,.21],
    ['resale',.28,.58],['towing',.51,.55],['electrics',.74,.52],['queue',.49,.83]
  ]
  for(const [id,x,y] of areas){
    pointer('down',x,y)
    pointer('up',x,y)
    assert.equal(hits.at(-1),id)
  }
  pointer('down',.01,.01)
  pointer('up',.01,.01)
  pointer('down',.22,.33)
  pointer('move',.48,.29)
  pointer('up',.48,.29)
  assert.equal(hits.length,areas.length)
  scene.dispose()
})

test('Посты и стоянка перестраиваются на паузе, даже при переходе из общей сцены',async()=>{
  const {create,step}=await workshopHarness(),positions=new Map()
  const scene=create('site',null,(id,x,y,w,h)=>positions.set(id,x>0&&x<w&&y>0&&y<h))
  scene.active(true)
  const empty=step()
  assert.equal(positions.size,23)
  assert.ok(positions.get('welding'))
  scene.setOccupancy([2,0,1,2],3)
  assert.ok(!step().equals(empty))
  positions.clear()
  scene.setDirection('welding')
  const occupied=step()
  assert.equal(positions.size,17)
  for(const name of ['weld1','weld2','weld3','weld4','queue'])assert.ok(positions.get(name),name)
  scene.setOccupancy([2,0,1,2],0)
  const noQueue=step()
  assert.ok(!noQueue.equals(occupied))
  scene.setOccupancy([0,0,0,0],0)
  assert.ok(!step().equals(noQueue))
  scene.setDirection('site')
  assert.ok(step().equals(empty))
  scene.dispose()
})

test('Один кадр показывает 11 шасси в двух рядах и свободное место в панораме и на стоянке',async()=>{
  const {create,step}=await workshopHarness(),positions=new Map()
  const scene=create('site',null,(spot,x,y,w,h)=>{
    if(x>0&&x<w&&y>0&&y<h)positions.set(spot,[12+x,50+y])
  })
  const posts=[2,1,1,2],models=[1,2,3,4,1,2,3,4,5,6,6,5,4,3,2,1]
  const slots=Array.from({length:12},(_,i)=>'park'+i)
  scene.active(true)
  scene.setOccupancy(posts,11,models)
  for(const [id,views] of [['site',['all','parking']],['welding',['all','queue']]]){
    scene.setDirection(id)
    let eleven
    for(const view of views){
      positions.clear()
      scene.select(view)
      eleven=step()
      // Raycast all twelve slots in this exact frame, without moving the camera.
      for(const [i,spot] of slots.entries()){
        const name=id+' / '+view+' / '+spot
        assert.ok(positions.has(spot),name)
        const hit=scene.hitAt(...positions.get(spot))
        assert.equal(hit?.spot,spot,name)
        assert.equal(hit.vehicle,i<11,name)
      }
      const ys=slots.map(spot=>positions.get(spot)[1])
      assert.ok(Math.max(...ys.slice(0,6))<Math.min(...ys.slice(6)),id+' / '+view+' / два ряда')
    }
    // A late queue entry must use its own model code, not a generic fallback.
    const changed=models.slice()
    changed[14]=3
    scene.setOccupancy(posts,11,changed)
    assert.ok(!step().equals(eleven),id+' / модель 11')
    scene.setOccupancy(posts,11,models)
    assert.ok(step().equals(eleven))
  }
  scene.setOccupancy(posts,12,models)
  const full=step()
  const last=positions.get('park11')
  assert.equal(scene.hitAt(...last)?.vehicle,true)
  scene.setOccupancy(posts,12,[...models.slice(0,15),3])
  assert.ok(!step().equals(full),'Последнее место использует шестнадцатый код модели')
  scene.setOccupancy(posts,11,models)
  step()
  assert.equal(scene.hitAt(...last)?.vehicle,false)
  scene.dispose()
})

test('Поднятое шасси не перекрывает свободный пост, отмена возвращает машину на стоянку',async()=>{
  for(const id of ['site','welding']){
    const {create,step}=await workshopHarness(),positions=new Map()
    const scene=create(id,null,(spot,x,y)=>positions.set(spot,[12+x,50+y]))
    scene.setOccupancy([0,2,0,0],2)
    scene.active(true)
    const baseline=step()
    const locate=(spot,vehicle)=>{
      const [x,y]=positions.get(spot)
      for(let offset=0;offset<=20;offset++){
        const point=[x,y+offset]
        const hit=scene.hitAt(...point)
        if(hit?.spot===spot&&hit.vehicle===vehicle)return point
      }
      assert.fail(id+' / '+spot)
    }
    const source=locate('park0',true)
    const target=locate('weld3',false)
    scene.carryVehicle('park0',...target)
    assert.ok(!baseline.equals(step()))
    assert.equal(scene.hitAt(...target)?.spot,'weld3')
    assert.ok(!scene.hitAt(...source)?.vehicle)
    scene.releaseVehicle()
    assert.ok(baseline.equals(step()))
    assert.equal(scene.hitAt(...source)?.spot,'park0')
    assert.equal(scene.hitAt(-1,-1),null)
    scene.dispose()
  }
})

test('Кабина зависит от модели на стоянке, на посту и в следующем цехе без перезапуска сцены',async()=>{
  const {create,step}=await workshopHarness(),scene=create('welding')
  scene.active(true)
  function distinctFrames(posts,count,models){
    const frames=[]
    for(const kind of [0,1,2,3,4,5,6]){
      scene.setOccupancy(posts,count,models(kind),{paint:kind})
      const snapshot=step()
      assert.ok(!frames.some(previous=>previous.equals(snapshot)),scene.direction+' / '+kind)
      frames.push(snapshot)
    }
    scene.setOccupancy(posts,count,models(1),{paint:1})
    assert.ok(step().equals(frames[1]))
  }
  scene.select('queue')
  distinctFrames([0,0,0,0],1,kind=>[0,0,0,0,kind])
  scene.select('posts')
  distinctFrames([0,0,1,0],0,kind=>[0,0,kind])
  scene.setDirection('paint')
  distinctFrames([0,0,0,0],0,()=>[])
  scene.dispose()
})
