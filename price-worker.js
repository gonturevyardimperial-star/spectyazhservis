// Runs in a disposable browser worker with networking disabled.
// SheetJS is prepended by price-reader.mjs, never loaded from the workbook.
;(()=>{
  let source,csv
  const stop=message=>{throw new Error(message)}
  const tooLarge='Большой файл. Оставьте до 5 000 позиций и первые 100 столбцов.'
  const wrongFormat='Не удалось прочитать файл. Сохраните его как XLSX, XLS или CSV без пароля.'
  function checkZip(bytes){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    const word=i=>view.getUint16(i,true),dword=i=>view.getUint32(i,true)
    let end=bytes.length-22
    while(end>=Math.max(0,bytes.length-65557)&&dword(end)!==0x06054b50)end--
    if(end<0||dword(end)!==0x06054b50)stop(wrongFormat)
    let pos=dword(end+16),total=0
    if(word(end+10)>2500)stop(tooLarge)
    for(let i=0;i<word(end+10);i++){
      if(pos+46>end||dword(pos)!==0x02014b50||word(pos+8)&1)stop(wrongFormat)
      total+=dword(pos+24)
      if(total>64*1024*1024)stop(tooLarge)
      pos+=46+word(pos+28)+word(pos+30)+word(pos+32)
    }
  }
  function csvData(bytes){
    if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le').decode(bytes)
    if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be').decode(bytes)
    try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
    catch{return new TextDecoder('windows-1251').decode(bytes)}
  }
  function open(bytes,ext){
    if(!bytes.length||bytes.length>10*1024*1024)stop(tooLarge)
    if(!['xlsx','xls','csv'].includes(ext))stop(wrongFormat)
    csv=ext==='csv'
    if(!csv){
      if(bytes[0]===80&&bytes[1]===75)checkZip(bytes)
      else if(bytes[0]!==208||bytes[1]!==207)stop(wrongFormat)
    }
    const input=csv?csvData(bytes):bytes
    if(csv&&(/^\s*</.test(input)||input.includes('\0')))stop(wrongFormat)
    const opts={type:csv?'string':'array',dense:true,cellHTML:false,cellFormula:true,cellText:true,
      sheetRows:10001,raw:true,bookVBA:false,bookFiles:false}
    if(csv){
      const samples=input.split(/\r?\n/,18).filter(line=>line.trim()).map(line=>line.replace(/"(?:[^"]|"")*"/g,''))
      const count=delimiter=>samples.filter(line=>line.includes(delimiter)).length
      opts.FS=count('\t')>count(';')?'\t':count(';')?';':','
    }
    source=XLSX.read(input,opts)
  }
  function rowsOf(index){
    const sheet=source.Sheets[source.SheetNames[index]]
    if(!sheet)stop(wrongFormat)
    if(!sheet['!ref'])return []
    const {e}=XLSX.utils.decode_range(sheet['!fullref']||sheet['!ref'])
    if(e.r>=10000||e.c>=100)stop(tooLarge)
    const output=[]
    let chars=0
    for(let r=0;r<=e.r;r++){
      const row=sheet['!data']?.[r]
      if(!row)continue
      const values=[],raw={}
      for(let c=0;c<=Math.min(e.c,row.length-1);c++){
        const cell=row[c]
        let text=''
        if(cell){
          if(cell.t==='e'||cell.f&&cell.v==null)text='#ОШИБКА'
          else if(cell.v!=null){
            text=String(cell.w??cell.v).replace(/\s+/g,' ').trim()
            if(cell.t==='n'&&Number.isFinite(cell.v))raw[c]=cell.v
          }
        }
        chars+=text.length
        if(chars>6000000)stop(tooLarge)
        values.push(text)
      }
      if(values.some(Boolean))output.push({n:r+1,values,raw})
    }
    return output
  }
  self.onmessage=({data})=>{
    try{
      if(data.buffer){source=null;open(new Uint8Array(data.buffer),data.ext)}
      const index=data.index||0
      self.postMessage({sheets:source.SheetNames,index,rows:rowsOf(index)})
    }catch(error){
      self.postMessage({error:error.message===tooLarge?tooLarge:wrongFormat,sheets:source?.SheetNames||[]})
    }
  }
})()
