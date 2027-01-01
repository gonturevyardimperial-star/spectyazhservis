import {readFileSync} from 'node:fs'

export const pricePath='/assets/price-reader-v1.js'
let script
export function priceReader(){
  if(!script){
    const read=path=>readFileSync(new URL(path,import.meta.url),'utf8')
    // Local worker only. No worksheet, URL or original file is sent to a third party.
    script=['/*! SheetJS Community Edition\n'+read('./node_modules/xlsx/LICENSE')+'\n*/',
      read('./node_modules/xlsx/dist/xlsx.full.min.js'),';',read('./price-worker.js')].join('\n')
  }
  return new Response(script,{headers:{'content-type':'application/javascript; charset=utf-8',
    'content-security-policy':"default-src 'none'; connect-src 'none'; object-src 'none'",
    'cross-origin-resource-policy':'same-origin','cache-control':'private, max-age=3600',
    'x-content-type-options':'nosniff'}})
}
