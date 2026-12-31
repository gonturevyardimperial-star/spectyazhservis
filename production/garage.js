// The same physical scale and finishes in all the cutaway workshops.
// Generate each surface once, locally. No image, customer data or network requests.
const finishMaps=new Map()
function finishMap(kind){
  if(finishMaps.has(kind))return finishMaps.get(kind)
  const masonry=kind==='brick',road=kind==='asphalt'
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  if(!ctx.drawImage)return null
  const w=canvas.width=masonry?1536:1024,h=canvas.height=masonry?510:road?768:512
  const pixels=ctx.createImageData(w,h),data=pixels.data
  let seed=127
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)-.5
  const clouds=Float32Array.from({length:65536},rand)
  function noise(x,y){
    const u=x|0,v=y|0,a=x-u,b=y-v,i=(u+v*256)&65535
    return (clouds[i]*(1-a)+clouds[(i+1)&65535]*a)*(1-b)+
      (clouds[(i+256)&65535]*(1-a)+clouds[(i+257)&65535]*a)*b
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4
    const stain=noise(x/49,y/42),grain=noise(x/6,y/5),dust=rand()+rand()
    let c,r,g,b
    if(masonry){
      const py=y+stain*1.72+grain*.57,row=Math.floor(py/17),low=row>=22
      const px=x+24*(row&1)+grain*.9+noise(x/19,y/11)*1.3
      const u=(px+48)%48,v=(py+17)%17,edge=Math.min(u,48-u,v,17-v)
      c=(low?65:209)+clouds[((px/48|0)+row*53)&65535]*21+stain*16+grain*15+dust*16
      if(edge<.92)c=(low?120:171)+dust*15
      else if(edge<1.78)c+=v<2||u<2?21:-26
      else if(v>14.1)c-=8
      c*=.81+.19*Math.min(1,(h-y)/48)
      r=c+5;g=c-1;b=c-6
    }else if(road){
      c=72+dust*36+grain*10+stain*12+noise(x/2,y/2)*13
      r=c+2;g=c;b=c+1
    }else{
      const rust=Math.max(0,noise(x/25,y/6)*1.3+grain*.43+dust*.25-.33)
      c=101+stain*26+grain*22+dust*25+noise(x/104,y)*21
      r=c+rust*69;g=c+4-rust*24;b=c+9-rust*80
    }
    data[i]=r;data[i+1]=g;data[i+2]=b;data[i+3]=255
  }
  ctx.putImageData(pixels,0,0)
  finishMaps.set(kind,canvas)
  return canvas
}

function garageKit(kit,compact){
  const {box,group,mesh,cyl,shadow}=kit
  const finishes=new Map()
  function surface(kind){
    if(!finishes.has(kind)){
      const image=finishMap(kind),map=image?new T.CanvasTexture(image):null
      if(map){map.colorSpace=T.SRGBColorSpace;map.anisotropy=4}
      const material=new T.MeshStandardMaterial({
        map,color:map?0xffffff:{brick:0xcac1b7,asphalt:0x565354,shutter:0x686b70}[kind],
        roughness:kind==='shutter'?.66:.96,metalness:kind==='shutter'?.22:0
      })
      finishes.set(kind,material)
    }
    return finishes.get(kind)
  }
  const asphalt=()=>surface('asphalt')
  function shutter(root,x,width,height){
    const door=group(root,x,0,-5.75),steel=surface('shutter')
    const n=Math.ceil(height/(compact?.29:.17)),step=height/n
    box(door,steel,width,height,.12,0,height/2,0)
    for(let i=0;i<n;i++){
      const y=(i+.45)*step
      box(door,'#383939',width,.029,.035,0,y,.076)
      box(door,'#838180',width,.019,.033,0,y-.026,.078)
    }
    for(const s of [-1,1]){
      box(door,steel,.133,height,.187,s*width/2,height/2,.048)
      box(door,'#363532',.037,height,.02,s*(width/2-.085),height/2,.107)
    }
    box(door,steel,width+.23,.328,.307,0,height+.078,.028)
    box(door,'#343334',width-.05,.082,.046,0,height-.088,.173)
    box(door,'#353638',width,.083,.15,0,.043,.101)
    shadow(door,width*1.45,1.33,0,.02,.66,.012)
    return door
  }
  function room(root){
    const height=5.85,brick=surface('brick'),edge='#c7bcb0',iron='#363537'
    box(root,'#373739',18.36,.31,12.33,0,-.191,0)
    box(root,asphalt(),18.36,.053,12.33,0,-.0265,0)
    // The top and reveals are cut masonry. UVs continue around openings.
    function panel(parent,width,x,bottom=0,top=height){
      const geo=new T.BoxGeometry(width,top-bottom,.18),{uv,position:p}=geo.attributes
      for(let i=0;i<p.count;i++){
        const u=(p.getX(i)+x+9.18)/18.36,v=(p.getY(i)+(top+bottom)/2)/height
        uv.setXY(i,u,v)
      }
      mesh(parent,geo,brick,x,(bottom+top)/2,0)
      if(top===height)box(parent,edge,width,.044,.185,x,height,0)
      if(!bottom)box(parent,'#454242',width,.054,.21,x,.026,0)
    }
    const back=group(root,0,0,-5.94)
    panel(back,18.36,0)
    shadow(root,17.92,1.27,0,-5.43,.68,.012)
    for(const side of [-1,1]){
      const wall=group(root,side*9.09,0,0)
      wall.rotation.y=-side*Math.PI/2
      const end=compact?-1.42:6.16
      const part=(a,b,min,max)=>panel(wall,b-a,side*(a+b)/2,min,max)
      if(side===-1&&!compact){
        part(-5.84,end,0,4.32)
        part(-5.84,end,5.21)
        part(-5.84,-4.51,4.32,5.21)
        part(-1.6,-1.27,4.32,5.21)
        part(1.64,end,4.32,5.21)
        for(const x of [3.055,-.185]){
          for(const y of [4.32,5.21])box(wall,'#786f65',3.015,.071,.23,x,y,0)
          for(const s of [-1,1])box(wall,'#857d74',.068,.92,.23,x+s*1.46,4.765,0)
        }
        // Wall-mounted inspection camera and a rack of four spare tyres.
        const camera=group(wall,-2.83,4.35,.14)
        box(camera,iron,.25,.37,.11,0,0,0)
        box(camera,iron,.122,.114,.4,0,0,.175)
        const head=group(camera,0,.115,.433)
        head.rotation.y=-.87;head.rotation.x=.175
        box(head,'#34383b',.26,.207,.548,0,0,0,.027)
        box(head,'#615d58',.31,.044,.627,0,.115,.035)
        cyl(head,'#141a21',.073,.073,.083,0,0,.295).rotation.x=Math.PI/2
        const tyre=new T.TorusGeometry(.355,.109,10,32)
        for(const x of [-2.41,-3.54])for(const y of [2.19,3.23]){
          box(wall,iron,.11,.15,.233,x,y+.194,.17)
          const ring=mesh(wall,tyre,'#262424',x,y,.231)
          ring.scale.z=1.27
          for(const d of [-1,1])mesh(wall,new T.TorusGeometry(.367,.011,4,32),'#3a3532',x,y,.231+d*.13)
        }
      }else part(-5.84,end)
      if(!compact){
        shadow(root,1.03,11.86,side*8.606,0,.48,.011)
        wall.userData.cutaway=side
      }
    }
  }
  return {...kit,room,asphalt,shutter,compact}
}

// Broad overhead skylights, dark horizon and strip lights reflected in
// paint and glass. Prefiltered by Three for the selected roughness.
function studioWindows(){
  const w=256,h=128,data=new Float32Array(w*h*4)
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const u=x/w,v=y/h,i=4*(x+y*w)
    const window=v>.55&&v<.73&&Math.abs(u*9%1-.5)<.34
    const light=v>.79&&v<.87&&Math.abs(u*4%1-.5)<.37
    const l=light?4:window?1.95:v<.44?.095:v<.54?.036:.34
    data[i]=l;data[i+1]=l*.993;data[i+2]=l*(window?1.14:.96);data[i+3]=1
  }
  const map=new T.DataTexture(data,w,h,T.RGBAFormat,T.FloatType)
  map.mapping=T.EquirectangularReflectionMapping;map.needsUpdate=true
  return map
}
