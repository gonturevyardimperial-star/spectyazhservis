// Synthetic preview records only. Production imports never use this module.
import {workspaceRequest,addTrustedSupplyReport,WORKSPACE_KEY} from './workspace.mjs'

export function scopedPreviewStore(store,ownerId){
 const key=k=>'preview/'+ownerId+'/'+k
 return {
  get:k=>store.get(key(k)),
  getWithMetadata:k=>store.getWithMetadata(key(k)),
  setJSON:(k,value,options)=>store.setJSON(key(k),value,options)
 }
}
function memoryStore(){
 const values=new Map();let rev=0
 return {
  async get(k){return structuredClone(values.get(k)?.data??null)},
  async getWithMetadata(k){return structuredClone(values.get(k)??null)},
  async setJSON(k,data,{onlyIfNew,onlyIfMatch}={}){
   if(onlyIfNew&&values.has(k)||onlyIfMatch&&values.get(k)?.etag!==onlyIfMatch)return {modified:false}
   values.set(k,{etag:String(++rev),data:structuredClone(data)});return {modified:true}
  }
 }
}
export async function seedPreview(target){
 if(await target.get(WORKSPACE_KEY))return
 const store=memoryStore()
 const actors={owner:{id:'demo_owner',name:'Владелец · тест',role:'owner'}}
const month='2027-01'
let state=await workspaceRequest(store,actors.owner,{op:'load'})
async function save(op,record){
 state=await workspaceRequest(store,actors.owner,{op,rev:state.rev,nonce:'fixture_'+String(state.rev).padStart(6,'0'),...(op==='saveScenario'?{scenario:record}:{record})})
}
await save('upsertClient',{id:'demo_client_01',name:'Демонстрационный автопарк',phone:'',email:'',note:'Вымышленный клиент для проверки интерфейса.'})
const directions=['platforms','paint','pneuma','resale','towing','electrics']
const labels=['Установка платформы','Покраска кабины','Монтаж пневмоподвески','Переоборудование для продажи','Эвакуация машины','Диагностика проводки']
for(let i=0;i<directions.length;i++){
 const orderId='demo_order_'+directions[i]
 await save('upsertOrder',{id:orderId,direction:directions[i],clientId:i===3?null:'demo_client_01',
  vehicle:'Тестовый автомобиль '+String(i+1),plate:'',vin:'',workDescription:labels[i],
  status:i===1?'completed':i===2?'waiting_parts':'in_progress',price:(i===3?1500000:[600000,120000,45000,0,18000,26000][i])*100,
  estimatedLabor:1000000,actualLabor:i===1?1100000:null,estimatedOther:0,actualOther:i===1?0:null,
  costsComplete:i===1,materialsComplete:true,dueDate:'2027-01-'+String(12+i*2).padStart(2,'0'),
  completedDate:i===1?'2027-01-10':null,purchasePrice:i===3?90000000:null,purchaseDate:i===3?'2027-01-02':null})
 await save('upsertMaterial',{id:'demo_material_'+i,orderId,name:['Комплект профиля','Грунт и краска','Комплект пневмоподвески','Материалы переоборудования','Расходные материалы','Проводка и разъёмы'][i],
  quantity:1,unit:'компл.',unitPrice:(i===3?210000:18000)*100,status:i===1?'received':i===2?'ordered':'estimate',note:'Тестовая строка; не является закупкой.'})
}
await save('saveScenario',{month,goal:300000000,fixedCosts:70000000,otherCosts:0,
 tax:{mode:'manual',rateBps:null,amount:15000000},
 directions:directions.map((id,i)=>({id,volume:[6,18,50,2,70,30][i],price:[700000,160000,45000,1500000,18000,26000][i]*100,
 materials:[300000,30000,20000,1100000,6000,7000][i]*100,labor:[90000,30000,6000,70000,5000,7000][i]*100,
 other:0,capacity:[10,22,70,3,100,45][i]}))})
await addTrustedSupplyReport(store,{jobId:'demo_supply_01',orderId:'demo_order_electrics',title:'Пример результата снабжения',
 text:'Тестовая карточка предложения. В рабочем режиме здесь будут характеристики, цены и проверенные источники. Поиск поставщиков в этом предпросмотре не выполняется.',sources:[],createdBy:'demo_owner'})

 await target.setJSON(WORKSPACE_KEY,await store.get(WORKSPACE_KEY),{onlyIfNew:true})
}
