const byId=id=>document.getElementById(id)
const nav=document.querySelector('nav'),menu=byId('menu')
function navState(open){nav.classList.toggle('open',open);menu.setAttribute('aria-expanded',String(open));menu.textContent=open?'×':'☰'}
menu.onclick=()=>navState(!nav.classList.contains('open'))
nav.onclick=()=>navState(false)
document.addEventListener('keydown',e=>{if(e.key==='Escape')navState(false)})
const slides=[['gallery-slider.webp','Слайдер с КМУ'],['gallery-sliding.webp','Сдвижная платформа в цехе'],['lomanaya.webp','Ломаная платформа'],['bril.webp','Бриль для частичной погрузки'],['slider.webp','Слайдер в положении погрузки']]
let index=0
function slide(delta){index=(index+slides.length+delta)%slides.length;const [url,title]=slides[index];byId('heroImg').src='/platformy/'+url;byId('heroImg').alt=title;byId('caption').textContent=title}
byId('prev').onclick=()=>slide(-1)
byId('next').onclick=()=>slide(1)
for(const el of document.querySelectorAll('.zoom,#enlarge'))el.onclick=()=>{
 const img=el.querySelector('img')
 byId('big').src=img.src;byId('big').alt=img.alt;byId('viewer').showModal()
}
byId('exit').onclick=()=>byId('viewer').close()
byId('viewer').onclick=e=>{if(e.target===byId('viewer'))byId('viewer').close()}
