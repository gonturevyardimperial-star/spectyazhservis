const byId=id=>document.getElementById(id)
const nav=document.querySelector('nav'),menu=byId('menu')
function navState(open){nav.classList.toggle('open',open);menu.setAttribute('aria-expanded',String(open));menu.textContent=open?'×':'☰'}
menu.onclick=()=>navState(!nav.classList.contains('open'))
nav.onclick=()=>navState(false)
document.addEventListener('keydown',e=>{if(e.key==='Escape')navState(false)})
