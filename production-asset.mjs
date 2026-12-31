import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname,resolve} from 'node:path'

export const productionPath='/assets/production.js'
let cached

// Only these two local sources enter the public response. Keep Three's CommonJS
// bindings separate from the scene and from the CRM's inline script.
function buildScript(){
  const entry=createRequire(import.meta.url).resolve('three')
  const license=readFileSync(resolve(dirname(entry),'../LICENSE'),'utf8')
  const three=readFileSync(entry,'utf8')
  // Static allowlist, independent of the requested URL and the current user.
  const scene=['production.js','production/garage.js','production/light.js','production/heavy.js','production/fleet.js','production/car.js','production/resale.js','production/electrics.js',
    'production/paint.js','production/pneuma.js','production/towing.js',
    'production/transit.js','production/welding.js','production/site.js']
    .map(file=>readFileSync(new URL(file,import.meta.url),'utf8')).join('\n')
  return Buffer.from(`/*! Three.js
${license}
*/
(()=>{
'use strict';
const T={};
((exports)=>{
${three}
})(T);
${scene}
})();
`)
}

// Both Node HTTP adapters suppress the body for HEAD after computing its length.
export function productionAsset({preview=false,headers={}}={}){
  const body=preview?buildScript():(cached??=buildScript())
  return new Response(body,{headers:{
    ...headers,
    'content-type':'text/javascript; charset=utf-8',
    'x-content-type-options':'nosniff',
    'cross-origin-resource-policy':'same-origin',
    'referrer-policy':'no-referrer',
    'cache-control':preview?'no-store':'public, max-age=0, must-revalidate',
    'vary':'Accept-Encoding'
  }})
}
