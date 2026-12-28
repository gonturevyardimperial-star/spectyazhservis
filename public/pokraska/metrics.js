const counter=116011493
window.ym=window.ym||function(){(window.ym.a=window.ym.a||[]).push(arguments)}
ym.l=Date.now()
const tag=document.createElement('script')
tag.async=true;tag.src='https://mc.yandex.ru/metrika/tag.js?id='+counter
document.head.appendChild(tag)
ym(counter,'init',{ssr:true,clickmap:true,webvisor:false,referrer:document.referrer,url:location.href,accurateTrackBounce:true,trackLinks:true})
function goal(id){ym(counter,'reachGoal',id)}
document.addEventListener('click',e=>{
 const a=e.target.closest('a')
 if(a?.protocol==='tel:')goal('paint_call')
 if(a?.protocol==='sms:')goal('paint_sms')
})
