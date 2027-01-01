import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {workspaceView,WORKSPACE_KEY} from '../workspace.mjs'
import {serve} from '../panel.mjs'
import {attachCostSource} from '../order-cost-source.mjs'

const owner={id:'fixture_owner',role:'owner'}
const asOf='2033-04-15'
const item=['A927',19,16008,2002,null,3003,1001,0]
const bundle=['ТЕСТ-2',17,25004,null,null,null,null,1]
const config=(...rows)=>JSON.stringify({asOf,rows})
const source={asOf,row:19,labor:[2002,null,3003],documents:1001,bundle:false}
function fixture(){
  const {scenario}=workspaceView(null,owner)
  const first={id:'fixture_one',number:'А927',estimatedLabor:5005,estimatedOther:1001,
    actualLabor:null,actualOther:null,materialsComplete:true,status:'in_progress',direction:'platforms'}
  const second={...first,id:'fixture_two',number:bundle[0],estimatedLabor:0,estimatedOther:0}
  const line={id:'fixture_mat',orderId:first.id,status:'estimate',importMode:'estimate_only',
    quantity:1,unitPrice:10002,estimatedQuantity:1,estimatedUnitPrice:10002}
  return {schema:1,rev:7,scenario,orders:[first,second],clients:[],proposals:[],receipts:[],payments:[],
    legacyImport:{at:1,totals:{},counts:{}},materials:[
      line,{...line,id:'fixture_package',orderId:second.id,unitPrice:25004,estimatedUnitPrice:25004},
      {...line,id:'fixture_fact',orderId:second.id,status:'received',importMode:'actual_only',
        estimatedQuantity:null,estimatedUnitPrice:null}]}
}
const attach=(data,raw)=>attachCostSource(workspaceView(data,owner),raw).summary.costing

test('Breakdown uses order numbers, integer kopecks, and preserves blanks without changing any financial total',()=>{
  const state=fixture(),before=structuredClone(state)
  const costs=attach(state,config(bundle,item))
  assert.deepEqual(costs[0].source,source)
  assert.deepEqual(costs[1].source,{asOf,row:17,labor:[null,null,null],documents:null,bundle:true})
  assert.equal(costs[1].actual.known,10002)
  assert.deepEqual(costs.map(({source,...rest})=>rest),workspaceView(state,owner).summary.costing)
  assert.deepEqual(state,before)
  assert.deepEqual(attach(state,config([...item.slice(0,4),0,...item.slice(5)]))[0].source.labor,[2002,0,3003])
})

test('Malformed or absent settings, non-imported workspace and missing numbers do not add a source',()=>{
  const state=fixture()
  for(const raw of [undefined,'','not json','null',config(),config(['UNKNOWN',...item.slice(1)]),
     JSON.stringify({asOf:'2033-02-29',rows:[item]})]){
    assert.deepEqual(attach(state,raw),workspaceView(state,owner).summary.costing)
  }
  delete state.legacyImport
  assert.equal(attach(state,config(item))[0].source,undefined)
})

test('Conflicting totals, invalid rows and ambiguous source or order keys expose only a mismatch',()=>{
  for(const [index,value] of [[1,-1],[2,16007],[3,2001],[4,0.5],[5,-1],[6,0],[7,2],[8,'extra']]){
    const invalid=item.slice()
    invalid[index]=value
    assert.deepEqual(attach(fixture(),config(invalid))[0].source,{mismatch:true})
  }
  for(const duplicate of [item.with(0,'А927').with(1,21),item.with(0,'other')]){
    assert.deepEqual(attach(fixture(),config(item,duplicate))[0].source,{mismatch:true})
  }
  const state=fixture()
  state.orders[1].number='a927'
  assert.deepEqual(attach(state,config(item)).map(c=>c.source),[{mismatch:true},{mismatch:true}])
})

test('A balanced shift between categories or a split bundle cannot retain the old explanation',()=>{
  const state=fixture()
  state.orders[0].estimatedLabor++
  state.orders[0].estimatedOther--
  state.materials[1].estimatedUnitPrice-=1
  state.materials.push({...state.materials[1],id:'additional_line',estimatedUnitPrice:1})
  const costs=attach(state,config(item,bundle))
  assert.deepEqual(costs.map(c=>c.estimated.known),[16008,25004])
  assert.deepEqual(costs.map(c=>c.source),[{mismatch:true},{mismatch:true}])
})

test('Only the live owner view receives the private breakdown, never exports, preview or staff',async t=>{
  const previous=process.env
  process.env={...previous,WORKSPACE_COST_SOURCE_V1:config(item),WORKSPACE_SHEETS_GATEWAY:'',
    WORKSPACE_SHEETS_AUTH:'',WORKSPACE_SHEETS_ID:''}
  t.after(()=>{process.env=previous})
  const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('Network disabled')})
  const state=fixture(),origin='https://portal.example.invalid'
  async function request(role,path='/api/workspace',op='load'){
    const user={role,id:'fixture_'+role,name:'Тест'}
    const token=randomBytes(32).toString('base64url')
    const auth={users:[user],sessions:[{id:user.id,key:createHash('sha256').update(token).digest('hex'),
      exp:Math.floor(Date.now()/1000)+600}]}
    const store={async touch(){},async get(key){
      if(key==='auth')return structuredClone(auth)
      // The preview deliberately has an identical imported number.
      if(key===WORKSPACE_KEY||key==='preview/'+user.id+'/'+WORKSPACE_KEY)return structuredClone(state)
      return null
    }}
    const response=await serve(new Request(origin+path,{method:'POST',headers:{origin,'x-panel':'sts',
      'content-type':'application/json','x-sts-user':user.id,cookie:'__Host-sts='+token},
      body:JSON.stringify({op})}),{ip:'127.0.0.1'},store,{origin})
    assert.equal(response.status,200)
    return response.json()
  }
  assert.deepEqual((await request('owner')).summary.costing[0].source,source)
  assert.equal((await request('viewer')).summary,undefined)
  for(const role of ['manager','editor','owner']){
    const limited=await request(role,'/api/manager')
    assert.equal(limited.role,'manager')
    assert.equal(limited.orders[0].number,'А927')
    for(const key of ['summary','materials','scenario'])assert.equal(Object.hasOwn(limited,key),false)
    for(const key of ['estimatedLabor','estimatedOther','actualLabor','actualOther'])
      assert.equal(Object.hasOwn(limited.orders[0],key),false)
    assert.equal(JSON.stringify(limited).includes(asOf),false)
    if(role!=='owner')assert.deepEqual(await request(role),limited)
  }
  assert.equal((await request('owner','/api/preview-owner')).summary.costing[0].source,undefined)
  assert.ok(!JSON.stringify(await request('owner','/api/workspace','export')).includes(asOf))
  assert.equal(network.mock.callCount(),0)
})

test('Owner-edited articles take precedence over a historical breakdown with equal subtotals',()=>{
  const state=fixture()
  state.orders[0].costLines=[{kind:'labor',name:'Подготовка',plan:5005,actual:null},
    {kind:'other',name:'Сбор',plan:1001,actual:null}]
  const result=attach(state,config(bundle,item))
  assert.equal(result[0].source,undefined)
  assert.equal(result[1].source.bundle,true)
})
