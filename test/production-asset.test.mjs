import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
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

test('Без WebGL модель рисует пять ракурсов, учитывает паузу и прекращает работу вне раздела',async()=>{
  let next=null,pixels=null,now=100
  const context={
    fillText(){},fillRect(){},createRadialGradient(){return {addColorStop(){}}},
    getImageData(x,y,w,h){return this.createImageData(w,h)},
    createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},
    putImageData(image){pixels=Buffer.from(image.data)}
  }
  const canvas=()=>({clientWidth:320,clientHeight:180,getContext:type=>type==='2d'?context:null,addEventListener(){}})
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
  const scene=window.createProductionScene(canvas())
  assert.equal(scene.simplified,true)
  assert.equal(scene.playing,false)
  assert.equal(next,null)
  scene.active(true)
  const frames=[]
  for(const name of ['all','truck','weld','crane','lift']){
    scene.select(name)
    const snapshot=step()
    assert.equal(next,null)
    assert.ok(!frames.some(previous=>previous.equals(snapshot)))
    frames.push(snapshot)
  }
  scene.setPlaying(true)
  const first=step()
  assert.ok(!first.equals(step()))
  scene.active(false)
  assert.equal(next,null)
  scene.active(true)
  scene.setPlaying(false)
  const paused=step()
  assert.equal(next,null)
  scene.rotate(.3,.12)
  assert.ok(!paused.equals(step()))
  scene.dispose()
  assert.equal(next,null)
})
