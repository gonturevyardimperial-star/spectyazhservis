import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createContext,runInContext} from 'node:vm'
import {orderCosting,materialAmount} from '../workspace.mjs'

const html=readFileSync(new URL('../workspace.html',import.meta.url),'utf8')
function dashboard(){
  const start=html.indexOf('function costRank(')
  const end=html.indexOf('function renderCosting()',start)
  assert.ok(start>0&&end>start)
  const ctx=createContext({money:String,fmt:String})
  runInContext(html.slice(start,end),ctx)
  return ctx
}
const {costMatch,costParts,costRollup}=dashboard()
function make(overrides={},items=[],source=null){
  const o={id:'fixture_order',status:'completed',price:320000,direction:'platforms',materialsComplete:true,
    costsComplete:false,actualLabor:null,actualOther:null,estimatedLabor:12000,estimatedOther:1000,...overrides}
  const ms=items.map((item,n)=>{
    const m={id:'item_'+n,orderId:o.id,quantity:1,estimatedQuantity:1,estimatedUnitPrice:7000,
      name:'Прокат',status:'estimate',unitPrice:6200,...item}
    return {...m,estimatedAmount:materialAmount(m,true),amount:materialAmount(m)}
  })
  return {o,c:{...orderCosting(o,ms),source},ms}
}
test('Детализация делит смету, не прибавляет старый итог и не удваивает закупки',()=>{
  const entry=make({},[
    {importMode:'estimate_only'},
    {importMode:'actual_only',status:'received'},
    {importMode:'actual_only',status:'ordered'},
    {importMode:'actual_only',status:'cancelled'}
  ],{labor:[7000,5000,null],documents:1000,bundle:false})
  const {o,c,ms}=entry
  const report=costRollup([entry])
  assert.equal(report.cost,20000)
  assert.equal(report.groups.material,7000)
  assert.equal(report.groups.labor,12000)
  assert.equal(report.articles.length,4)
  assert.equal(report.profit,300000)
  assert.equal(report.partial,6200)
  assert.equal(report.actual,null)
  assert.equal(report.actualResult,null)
  assert.equal(costParts(o,c,ms,true).filter(x=>x.kind==='material').length,1)
  assert.equal(costParts(o,{...c,source:{mismatch:true}},ms,false).filter(x=>x.kind==='labor').length,1)
})
test('Смешанная строка не становится металлом, без цены и без плана нельзя посчитать остаток',()=>{
  const one=make({estimatedLabor:0,estimatedOther:0,price:null},[{importMode:'estimate_only'}],
    {labor:[null,null,null],documents:null,bundle:true})
  const two=make({estimatedLabor:null})
  const report=costRollup([one,two,make({status:'cancelled'})])
  assert.equal(report.count,2)
  assert.equal(report.planned,1)
  assert.equal(report.cost,7000)
  assert.equal(report.groups.bundle,7000)
  assert.equal(report.groups.material,undefined)
  assert.equal(report.profit,null)
  assert.equal(report.price,null)
  assert.ok(costMatch(two.o,two.c,'noplan'))
  assert.ok(costMatch(one.o,one.c,'planned'))
  assert.equal(costRollup([]).actual,null)
  assert.equal(costRollup([]).cost,null)
})
test('Подтверждённый ноль, расходы на собственную машину и отрицательный остаток',()=>{
  const zero=make({costsComplete:true,actualLabor:0,actualOther:0,estimatedLabor:0,estimatedOther:0,price:0})
  assert.equal(costRollup([zero]).actual,0)
  assert.equal(costRollup([zero]).profit,0)
  const sale=make({direction:'resale',purchasePrice:500000,costsComplete:true,actualLabor:3000,actualOther:1000,
    costReview:{items:[{kind:'labor',name:'Монтаж',amount:3000},{kind:'other',name:'Учёт',amount:1000}]}
  },[{status:'received'}])
  const report=costRollup([sale,zero])
  assert.equal(report.groups.vehicle,500000)
  assert.equal(report.actual,510200)
  assert.equal(report.actualResult,-190200)
  assert.equal(report.partial,null)
  assert.equal(report.profit,-200000)
  assert.equal(costParts(sale.o,sale.c,sale.ms,true).reduce((s,x)=>s+x.value,0),report.actual)
})
test('У сброса фильтров и разрешения конфликта разные элементы',()=>{
  for(const name of ['cost-clear-filters','cost-reset','order-cost-fold','cost-metrics'])
    assert.equal(html.split('id="'+name+'"').length,2)
})
