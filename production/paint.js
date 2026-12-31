function buildPaint(root,kit){
  const {T,box,cyl,group,beam,label,glow,shadow,mesh}=kit
  const blue='#495863',ceramic='#e0dfd6',primer='#afb3b1',orangeRed='#bb402b',scarlet='#852e23'
  const led=glow('#fffbee'),gold=glow('#ffcc70')
  const B=(...a)=>box(root,...a)
  const disc=(p,c,r,d,x,y,z,n=16)=>{
    const part=cyl(p,c,r,r,d,x,y,z,n)
    part.rotation.x=Math.PI/2
    return part
  }
  // The door and two separately driven extraction fans sit on the back wall.
  kit.room(root)
  kit.shutter(root,0,6.6,4.62)
  for(const s of [-1,1]){
    const z=-.52+1.64*s
    B(dark,11.86,.02,.71,0,.014,z)
    for(let i=0;i<66;i++)B('#797e7e',.072,.014,.683,-5.82+.179*i,.031,z)
    for(const zEdge of [-3.35,4.87])B(yellow,5.75,.012,.09,3.55*s,.009,zEdge)
    B(yellow,.09,.012,8.29,6.405*s,.009,.75)
    for(const x of [3.76,8.32]){
      B(steel,.25,3.22,.19,x*s,2.96,-5.56,.024)
      B(led,.126,3.02,.051,x*s,2.96,-5.45)
    }
    // A folded duct with seams, supports and a short return to the wall.
    B('#989e9e',1.45,1.04,.6,6.294*s,4.9,-5.24,.043)
    for(const y of [4.67,5.26])B(steel,1.51,.067,.65,6.294*s,y,-5.24)
    B(dark,3.3,.57,.23,6.294*s,.94,-5.56,.032)
    for(let k=0;k<4;k++)B(silver,3.12,.038,.12,6.294*s,.741+k*.118,-5.39).rotation.x=.38
  }
  B(dark,4.35,.565,.083,0,5.24,-5.63,.036)
  label(root,'ПОКРАСКА',3.65,.43,0,5.24,-5.58,ice,dark)
  const rotors=[]
  for(const s of [-1,1]){
    const x=6.294*s,y=2.948
    B(steel,3.57,3.246,.44,x,y,-5.166,.149)
    B(blue,3.369,3.081,.275,x,y,-4.915,.107)
    disc(root,dark,1.45,.177,x,y,-4.744,40)
    disc(root,silver,1.373,.117,x,y,-4.613,40)
    disc(root,dark,1.28,.074,x,y,-4.525,40)
    const rotor=moving(group(root,x,y,-4.429))
    rotors.push(rotor)
    for(let j=0;j<6;j++){
      const blade=group(rotor);blade.rotation.z=Math.PI*j/3
      box(blade,'#8c9699',.436,.901,.105,.128,.73,0,.048).rotation.set(.08,.38,-.31)
      box(blade,ice,.351,.119,.104,.235,1.096,.034,.02).rotation.set(.08,.38,-.31)
    }
    disc(root,steel,.373,.173,x,y,-4.322)
    disc(root,yellow,.236,.163,x,y,-4.23)
    for(const dx of [-1.46,1.46])for(const dy of [-1.287,1.287])disc(root,silver,.078,.078,x+dx,y+dy,-4.75,8)
    // The thin guard leaves the moving blades visible in close-up.
    for(let j=-5;j<=5;j++){
      const h=2*Math.sqrt(1.37**2-(.238*j)**2)
      B(steel,.023,h,.032,x+.238*j,y,-4.13)
    }
    for(const dy of [-.61,.61])B(steel,2.45,.035,.038,x,y+dy,-4.104)
  }
  // Tins on the mixing bench and a mobile compressor with a coiled hose.
  const cans=[orangeRed,yellow,teal,'#365474',ice]
  function tin(x,y,z,c,r=.299){
    cyl(root,steel,r,r,.064,x,y+.035,z)
    cyl(root,c,r*.974,r*.974,.582,x,y+.351,z)
    cyl(root,silver,r*1.058,r*1.058,.064,x,y+.661,z)
    cyl(root,c,r*.823,r*.823,.024,x,y+.707,z)
    B(ice,r*1.17,.23,.041,x,y+.381,z+r*.935,.018)
    B(dark,r*.819,.042,.028,x,y+.396,z+r*1.024)
    B(steel,r*.531,.025,.028,x,y+.335,z+r*1.024)
  }
  shadow(root,4.67,2.936,7.544,-.923,.85)
  B(steel,2.13,1.292,1.627,7.572,.686,-1.126,.091)
  B(blue,2.228,.168,1.729,7.572,1.368,-1.126,.05)
  for(let j=0;j<3;j++){
    B('#42454a',1.906,.305,.123,7.567,.311+j*.367,-.276,.03)
    B(silver,1.301,.042,.117,7.567,.375+j*.367,-.196,.017)
  }
  for(let j=0;j<5;j++)tin(6.91+j%3*.657,1.46,j<3?-1.411:-.697,cans[j])
  for(let j=0;j<3;j++)tin(7.51+j%2*.664,.027,j<2?.356:1.04,cans[(j+1)%5])
  const ax=-7.123,az=1.94
  shadow(root,4.74,2.53,ax,az,.89)
  for(const s of [-1,1]){
    disc(root,dark,.24,.21,ax+s*.789,.253,az+.37)
    disc(root,silver,.111,.095,ax+s*.789,.253,az+.498,10)
    B(steel,.168,.36,.723,ax+s*.785,.327,az)
  }
  cyl(root,scarlet,.457,.457,1.958,ax,.851,az,24).rotation.z=Math.PI/2
  for(const s of [-1,1]){
    kit.ball(root,scarlet,.292,.457,.457,ax+.979*s,.851,az)
    cyl(root,steel,.468,.468,.048,ax+.709*s,.851,az,24).rotation.z=Math.PI/2
  }
  B(steel,1.648,.127,.802,ax,1.325,az,.05)
  B(dark,.932,.668,.672,ax-.26,1.694,az,.083)
  for(let j=0;j<5;j++)B(silver,.05,.535,.061,ax-.549+.146*j,1.689,az+.334)
  disc(root,dark,.241,.179,ax+.454,1.656,az+.192)
  disc(root,ice,.188,.056,ax+.454,1.656,az+.304)
  B(orangeRed,.048,.161,.037,ax+.48,1.703,az+.344).rotation.z=-.505
  const hose=new T.TorusGeometry(.432,.046,6,20)
  for(let j=0;j<3;j++)mesh(root,hose,dark,ax+.238,.906,az+.548+j*.087)
  beam(root,yellow,[ax+.618,1.237,az+.732],[ax+.743,1.483,az+.275],.087)
  // Freight body on the truck's existing flat deck.
  const base=group(root,-.63,.036,-.606),scale=1.16
  base.scale.setScalar(scale)
  base.userData.vehicle=true
  shadow(root,14.4,5.81,-.63,-.606,.89)
  shadow(root,10.869,3.884,-.63,-.606,.98)
  const example=group(base)
  buildTruck(example,kit)
  fleetPosition(base,kit,'paint',example,-.762,0,0,Math.PI/2,1.445,true)
  const left=-1.446,right=4.06,span=right-left,mid=(left+right)/2
  box(base,steel,5.73,2.451,.125,mid,2.613,-1.156)
  box(base,blue,5.605,2.347,.047,mid,2.611,-1.051)
  for(let i=0;i<12;i++)box(base,silver,.08,2.295,.055,left+.11+i*.477,2.61,-1.02)
  for(const x of [left-.053,right+.053]){
    box(base,ceramic,.126,2.437,2.318,x,2.611,0,.022)
    box(base,dark,.123,2.451,.112,x,2.613,1.162,.017)
    box(base,silver,.063,2.281,.067,x,2.61,1.236)
    for(const z of [-.855,-.49,-.125,.24,.605,.97])box(base,silver,.151,2.325,.039,x,2.613,z)
  }
  box(base,steel,5.782,.111,2.441,mid,1.453,0,.043)
  box(base,ceramic,5.834,.114,2.49,mid,3.828,0,.042)
  for(let i=0;i<11;i++)box(base,ice,.121,.046,2.167,left+.18+.518*i,3.893,0,.022)
  box(base,dark,5.816,.138,.143,mid,3.817,1.193,.033)
  for(let j=0;j<5;j++)box(base,j===0||j===4?gold:led,.355,.069,.037,left+.211+1.27*j,3.824,1.272)
  const shutters=[]
  const sill=1.509,slat=.25
  for(let i=0;i<9;i++){
    const strip=moving(group(base,mid,sill+slat*(i+.5),1.161))
    box(strip,primer,span,.245,.063,0,0,0,.012)
    box(strip,steel,span,.02,.032,0,-.12,-.019)
    box(strip,'#d1d1c8',span,.021,.019,0,.089,.033)
    const film=moving(group(strip))
    box(film,orangeRed,span,.243,.021,0,0,.055)
    box(film,'#d67350',span,.02,.01,0,.089,.069)
    box(film,scarlet,span,.032,.01,0,-.105,.069)
    shutters.push({strip,film})
  }
  // Servo carriage, two telescoping stages, trigger, nozzle and gravity cup.
  const trackZ=3.772
  B(steel,10.236,.165,.92,3.27,.105,trackZ,.052)
  for(const z of [-.334,.334])B(silver,10.07,.113,.098,3.27,.239,trackZ+z,.024)
  for(let i=0;i<35;i++)B(blue,.068,.052,.281,-1.552+i*.282,.204,trackZ)
  for(const x of [-1.70,8.234])B(yellow,.216,.373,1.038,x,.198,trackZ,.04)
  const slide=moving(group(root,0,0,trackZ))
  shadow(slide,3.368,2.213,0,0,.84)
  box(slide,dark,1.589,.369,1.091,0,.441,0,.072)
  box(slide,yellow,1.331,.211,1.126,0,.555,0,.049)
  for(let i=-2;i<=2;i++)box(slide,dark,.143,.177,.04,i*.245,.552,.569).rotation.z=-.354
  cyl(slide,steel,.479,.571,.214,0,.78,0,12)
  cyl(slide,orange,.291,.312,1.065,0,1.391,0,12)
  cyl(slide,dark,.34,.34,.148,0,1.878,0,12)
  const stage=moving(group(slide))
  cyl(stage,blue,.211,.211,1.221,0,-.585,0,12)
  cyl(stage,yellow,.244,.244,.15,0,0,0,12)
  const joint=moving(group(slide))
  cyl(joint,silver,.146,.146,1.176,0,-.524,0,12)
  box(joint,dark,.488,.478,.511,0,.033,0,.083)
  disc(joint,orange,.226,.083,0,.037,.259)
  disc(joint,silver,.113,.092,0,.037,.311)
  const angle=.683,reach=1.73
  const surface=.83
  const offset=(trackZ-surface)*Math.tan(angle)
  const tool=group(joint,-offset+Math.sin(angle)*reach,0,-trackZ+surface+Math.cos(angle)*reach)
  tool.rotation.y=angle
  const barrel=(c,r,h,z)=>disc(tool,c,r,h,0,0,z,12)
  barrel(dark,.073,.207,.033)
  barrel(silver,.171,.171,.161)
  barrel(yellow,.19,.133,.305)
  barrel(steel,.141,.201,.439)
  box(tool,teal,.318,.355,.728,0,.008,.825,.093)
  box(tool,teal,.23,.572,.256,0,-.288,1.016,.057).rotation.x=-.285
  box(tool,dark,.237,.137,.263,0,-.544,1.097,.037)
  box(tool,yellow,.131,.305,.069,0,-.251,.713,.029).rotation.x=-.33
  barrel(steel,.169,.373,1.32)
  barrel(orange,.226,.51,1.565)
  cyl(tool,steel,.087,.11,.214,0,.238,.708,10)
  cyl(tool,ice,.259,.126,.399,0,.498,.708,14)
  cyl(tool,orangeRed,.259,.23,.131,0,.616,.708,14)
  cyl(tool,dark,.292,.292,.076,0,.727,.708,14)
  cyl(tool,silver,.09,.09,.065,0,.796,.708,10)
  // Discrete grains keep the spray readable in both the canvas and GPU renderers.
  const spray=moving(group(tool,0,0,-.093))
  const grains=[]
  for(let i=0;i<6;i++){
    const layer=moving(group(spray))
    grains.push(layer)
    for(let j=0;j<11;j++){
      const a=i*2.7+j*2.4,r=Math.sqrt((j+.3)/11)
      const dx=.202*r*Math.sin(a),dy=.413*r*Math.cos(a)
      box(layer,[orangeRed,'#cc6c50','#dc9a79'][j%3],.038,.047,.131,dx,dy,0).rotation.x=dy*.65
    }
  }
  const coats=[0,1,2].map(n=>({start:4.15*n,reverse:n===1}))
  function animate(t){
    const sec=t%18
    rotors.forEach((g,i)=>g.rotation.z=(i?1:-1)*sec*Math.PI*2*11/18)
    const current=Math.min(2,Math.floor(sec/4.15))
    const {start,reverse}=coats[current]
    const sweep=n=>smooth((sec-coats[n].start)/3.76)
    const walk=reverse?1-sweep(current):sweep(current)
    const down=smooth((sec-3.76)/.39)+smooth((sec-7.91)/.39)
    const finish=smooth((sec-12.14)/.726),reset=smooth((sec-14.25)/3.69)
    slide.position.x=-.63+(left+span*walk)*scale+offset+finish*.85-reset*(span*scale+.85)
    joint.position.y=.036+(sill+slat*(7.5-3*down))*scale+1.74*reset
    stage.position.y=1.69+(joint.position.y-2.214)*.55
    spray.visible=sec-start<3.76
    for(let i=0;i<grains.length;i++){
      const u=(sec*4.5+i/6)%1
      const layer=grains[i]
      layer.position.z=-u*1.543
      layer.scale.set(.12+.88*u,.16+.84*u,.56+.52*u)
    }
    // Shutter slides behind the head rail and into the ceiling return.
    const lift=smooth((sec-13.012)/1.826)-smooth((sec-15.673)/2.041)
    for(let i=0;i<9;i++){
      const {strip,film}=shutters[i]
      const n=2-Math.floor(i/3)
      const width=sweep(n)
      film.visible=sec<15.23&&width>.001
      film.scale.x=Math.max(.001,width)
      film.position.x=(coats[n].reverse?1:-1)*span*(1-width)*.5
      const h=sill+slat*(i+.5)+lift*2.342
      strip.visible=h<3.85
      strip.position.y=Math.min(3.83,h)
    }
  }
  return {animate,views:{
    all:[0,2.4,0,-.335,.46,22.58,14.4],
    body:[-.57,2.33,.12,-.35,.194,14.24,6.69],
    gun:[2.59,2.55,2.051,-.097,.21,11.05,5.948],
    fans:[-6.31,2.97,-4.638,-.164,.211,6.39,4.754]
  }}
}
