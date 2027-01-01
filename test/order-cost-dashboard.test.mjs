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

test('Редактор сохраняет нулевые итоги и не распределяет общую оплату между профессиями',()=>{
  const {costEditorLines}=dashboard()
  const source={labor:[7000,5000,null],documents:null}
  const o=make({actualLabor:9000,estimatedOther:0,actualOther:0}).o
  const lines=costEditorLines(o,source)
  assert.deepEqual(Array.from(lines,x=>[x.name,x.plan,x.actual]),[
    ['Сварочные работы',7000,null],['Малярные работы',5000,null],
    ['Оплата труда',null,9000],['Прочие расходы',0,0]
  ])
  const entries=[{kind:'labor',name:'Сварочные работы',amount:4500},{kind:'labor',name:'Сварочные работы',amount:2300}]
  const reviewed=costEditorLines({...o,costReview:{items:entries}},source)
  assert.deepEqual(Array.from(reviewed.slice(0,3),x=>[x.plan,x.actual]),[[7000,4500],[5000,null],[null,2300]])
  assert.equal(entries.length,2)
  assert.equal(costEditorLines(o,{mismatch:true})[0].plan,12000)
})
test('Сохранённые в карточке статьи заменяют прошлую разбивку в отчёте, даже когда суммы те же',()=>{
  const {costEditorLines}=dashboard()
  const lines=[{kind:'labor',name:'Гибка',plan:12000,actual:11700},{kind:'other',name:'Сбор',plan:1000,actual:0}]
  const row=make({costLines:lines,actualLabor:11700,actualOther:0,costsComplete:true,
    costReview:{items:lines.map(({kind,name,actual})=>({kind,name,amount:actual})),noMaterials:true}
  },[],{labor:[7000,5000,null],documents:1000})
  assert.deepEqual(Array.from(costEditorLines(row.o,row.c.source),x=>x.name),['Гибка','Сбор'])
  const report=costRollup([row])
  assert.equal(report.cost,13000)
  assert.equal(report.actualResult,row.o.price-11700)
  assert.deepEqual(Array.from(report.articles,x=>x.name),['Гибка','Сбор'])
})
test('Расчёт в карточке совпадает с сервером для дробных количеств, закупок, перепродажи и неполного факта',()=>{
  const {inlineTotals,inlineMetrics}=dashboard()
  for(const status of ['ordered','received','cancelled']){
    for(const direction of ['platforms','resale']){
      for(const actual of [null,0,3500]){
        const items=[{kind:'labor',name:'Монтаж',plan:9000,actual:5000},
          {kind:'labor',name:'Окраска',plan:3000,actual},{kind:'other',name:'Сбор',plan:0,actual:0}]
        const {o,c,ms}=make({direction,price:20000,costLines:items,estimatedOther:0,
          actualLabor:5000+(actual??0),actualOther:0,costsComplete:true,purchasePrice:direction==='resale'?32000:null},[
          {status:'estimate',importMode:'estimate_only'},
          {status:'received',importMode:'actual_only',quantity:1.235,unitPrice:400010},
          {status,importMode:'both',estimatedQuantity:0.5,estimatedUnitPrice:1}
        ])
        const result=inlineTotals({...o,items},ms,direction==='resale')
        assert.equal(result.plan,c.estimated.known)
        assert.equal(result.actual,c.actual.known)
        assert.equal(!result.pending.length,c.actual.complete)
        assert.equal(!result.budget.length,c.estimated.complete)
        const html=inlineMetrics(o,result,true)
        if(c.actual.complete){
          assert.equal(result.balance,c.grossProfit)
          assert.match(html,/Валовая прибыль/)
          assert.match(html,/negative/)
        }else{
          assert.match(html,/Остаток до сверки/)
          assert.doesNotMatch(html,/Валовая прибыль/)
        }
      }
    }
  }
})
