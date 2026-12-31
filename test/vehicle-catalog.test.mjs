import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Script,runInNewContext} from 'node:vm'

const html=readFileSync(new URL('../workspace.html',import.meta.url),'utf8')
const source=html.split('// Vehicle catalog: start')[1].split('// Vehicle catalog: end')[0]
const {vehicleCatalog,vehicleModel,findVehicles}=runInNewContext(source+'\n;({vehicleCatalog,vehicleModel,findVehicles})')

test('Сценарий страницы CRM синтаксически корректен',()=>{
  new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1])
})

test('Каталог распознаёт модель, регистр, разделители и исполнение',()=>{
  for(const [text,name,kind] of [
    ['Форд транзит','Ford Transit',1],['Ford Transit 350 L3H2','Ford Transit',1],
    ['газель Некст','ГАЗель NEXT',2],['ГАЗ ГАЗель-NEXT','ГАЗель NEXT',2],['Gazelle Next','ГАЗель NEXT',2],
    ['ман тгх','MAN TGX',3],['MAN TGX 18.500','MAN TGX',3],
    ['газон некст','ГАЗон NEXT',5],['ГАЗон NEXT','ГАЗон NEXT',5],
    ['Форд Транзит Кастом','Ford Transit Custom',4],['Ford Transit Connect','Ford Transit Connect',4],
    ['Фольксваген Крафтер','Volkswagen Crafter',4],['МАН ТГЛ','MAN TGL',5],
    ['КамАЗ-54901','КамАЗ 54901',6],['КамАЗ 5490','КамАЗ 5490',6],
    ['Мерседес-Бенц Актрос','Mercedes-Benz Actros',6],['Галичанин КС-55713','Галичанин КС-55713',6]
  ]){
    const row=vehicleModel(text)
    assert.equal(row?.name,name,text)
    assert.equal(row.kind,kind,text)
  }
})

test('Все названия уникальны, читаются из свободного поля и помещаются в него',()=>{
  assert.equal(new Set(vehicleCatalog.map(row=>row.name)).size,vehicleCatalog.length)
  for(const row of vehicleCatalog){
    assert.ok(row.name.length<=200)
    assert.equal(vehicleModel(row.name),row,row.name)
    assert.ok([1,2,3,4,5,6].includes(row.kind))
  }
})

test('Неизвестный объект или неполный код не получают чужую модель',()=>{
  for(const text of [null,undefined,'','МАН','Форд','Оборудование','MAN TGXL','КамАЗ-54902','Транзитный рейс','MAN 54901']){
    assert.equal(vehicleModel(text),null,text)
  }
})

test('Поиск поддерживает части названия в любом порядке и ограничение марки',()=>{
  assert.ok(findVehicles('транз фор','Ford').some(row=>row.name==='Ford Transit'))
  assert.ok(findVehicles('Некст','ГАЗ').some(row=>row.name==='ГАЗон NEXT'))
  assert.equal(findVehicles('тгх','Ford').length,0)
  assert.ok(findVehicles('TGX','MAN').every(row=>row.brand==='MAN'))
  assert.equal(findVehicles('','').length,vehicleCatalog.length)
})
