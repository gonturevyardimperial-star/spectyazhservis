import test from 'node:test'
import assert from 'node:assert/strict'
import {Script} from 'node:vm'
import XLSX from 'xlsx'
import {priceReader} from '../price-reader.mjs'

// Run exactly the script served to the browser. Each file has an isolated worker.
const script=new Script(await priceReader().text())
function reader(){
  const replies=[]
  const self={postMessage:result=>replies.push(structuredClone(result))}
  script.runInNewContext({self,TextDecoder})
  return data=>{
    self.onmessage({data})
    assert.equal(replies.length,1)
    return replies.pop()
  }
}
const utf8=text=>new TextEncoder().encode(text).buffer
function windows1251(text){
  return Uint8Array.from(text,char=>{
    if(char==='ё')return 0xb8
    const code=char.charCodeAt(0)
    assert.ok(code<128||code>=0x410&&code<=0x44f)
    return code<128?code:code-0x410+0xc0
  }).buffer
}

for(const ext of ['xls','xlsx']){
  test(ext+' — второй лист, артикул с ведущими нулями, исходная и нулевая цены',()=>{
    const book=XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Условия поставки']]),'Описание')
    const sheet=XLSX.utils.aoa_to_sheet([
      ['Артикул','Наименование','Цена'],[],
      [17,'Профиль',345.67],['00008','Упаковка',0]
    ])
    sheet.A3.z='000000'
    sheet.C3.z='#,##0 "руб."'
    XLSX.utils.book_append_sheet(book,sheet,'Материалы')
    const read=reader()
    const first=read({ext,buffer:XLSX.write(book,{type:'array',bookType:ext})})
    assert.deepEqual(first.sheets,['Описание','Материалы'])
    assert.equal(first.index,0)
    assert.deepEqual(first.rows[0].values,['Условия поставки'])
    const second=read({index:1})
    assert.equal(second.index,1)
    assert.deepEqual(second.rows,[
      {n:1,values:['Артикул','Наименование','Цена'],raw:{}},
      {n:3,values:['000017','Профиль','346 руб.'],raw:{0:17,2:345.67}},
      {n:4,values:['00008','Упаковка','0'],raw:{2:0}}
    ])
    assert.ok(read({index:2}).error)
  })
}

test('XLSX — формула без вычисленного значения не превращается в нулевую цену',()=>{
  const sheet=XLSX.utils.aoa_to_sheet([['Болт',1]])
  sheet.B1={t:'n',f:'1+1'}
  const book=XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book,sheet,'Тест')
  const result=reader()({ext:'xlsx',buffer:XLSX.write(book,{type:'array',bookType:'xlsx'})})
  assert.deepEqual(result.rows,[{n:1,values:['Болт','#ОШИБКА'],raw:{}}])
})

test('CSV Windows-1251 — кириллица, кавычки, разделитель внутри названия и десятичная запятая',()=>{
  const buffer=windows1251('Артикул;Название;Цена\r\n007;"Крепёж; М6";12,30\r\n')
  const result=reader()({ext:'csv',buffer})
  assert.deepEqual(result.rows,[
    {n:1,values:['Артикул','Название','Цена'],raw:{}},
    {n:2,values:['007','Крепёж; М6','12,30'],raw:{}}
  ])
})

test('CSV UTF-8 — BOM, запятые в кавычках и табуляция',()=>{
  const cases=[
    ['\ufeffКод,Товар,Цена\n0001,"Болт, М5","3,10"\n',['0001','Болт, М5','3,10']],
    ['Код\tТовар\tЦена\n0032\tГайка\t0\n',['0032','Гайка','0']]
  ]
  for(const [text,values] of cases){
    const result=reader()({ext:'csv',buffer:utf8(text)})
    assert.deepEqual(result.rows[0].values,['Код','Товар','Цена'])
    assert.deepEqual(result.rows[1],{n:2,values,raw:{}})
  }
})

test('Неподдерживаемый тип, повреждённая книга и HTML вместо CSV отклоняются без строк',()=>{
  for(const [ext,text] of [['pdf','товар,цена'],['xls','товар,цена'],['xlsx','PK'],['csv','<html>Тест</html>']]){
    const result=reader()({ext,buffer:utf8(text)})
    assert.match(result.error,/Не удалось прочитать/)
    assert.equal(result.rows,undefined)
  }
})

test('Большие файлы и таблицы шире 100 колонок отклоняются без частичного импорта',()=>{
  for(const buffer of [new ArrayBuffer(10*1024*1024+1),utf8('Имя;'.repeat(101)),utf8('Товар;12\n'.repeat(10002))]){
    const result=reader()({ext:'csv',buffer})
    assert.match(result.error,/Большой файл/)
    assert.equal(result.rows,undefined)
  }
})
