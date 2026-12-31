function buildPaint(root,kit){
  const {T,box,cyl,group,beam,label,glow,shadow,mesh}=kit
  const sky='#8cbad0',blue='#397193',ceramic='#d9ebea',primer='#adc1d1',orangeRed='#ff4d31',scarlet='#d93227'
  const led=glow('#fcffe7'),aqua=glow('#8ffff3'),gold=glow('#ffeb72')
  const B=(...a)=>box(root,...a)
  const disc=(p,c,r,d,x,y,z,n=16)=>{
    const part=cyl(p,c,r,r,d,x,y,z,n)
    part.rotation.x=Math.PI/2
    return part
  }
  // White-panel spray booth with a recessed extraction grate and a cutaway canopy.
  B(dark,18.42,.61,12.41,0,-.478,0,.18)
  B(teal,18.33,.16,12.33,0,-.212,0,.06)
  B('#b0ccd7',18.23,.18,12.23,0,-.09,0,.057)
  for(let i=0;i<9;i++){
    B(ice,.023,.009,12.05,-8+i*2,.004,0)
    if(i<7)B(ice,18.11,.009,.023,0,.004,-5.7+i*1.9)
  }
  for(const s of [-1,1]){
    for(let i=0;i<5;i++)B(yellow,.44,.183,.042,6.03*s+i*.55*s,-.477,6.202).rotation.z=.34
    B(steel,11.86,.02,.71,0,.014,-.52+1.64*s)
    for(let i=0;i<66;i++)B('#628a9d',.072,.014,.683,-5.82+.179*i,.031,-.52+1.64*s)
    for(const z of [-3.35,4.87])B(yellow,5.75,.019,.1,3.55*s,.014,z)
    B(yellow,.105,.019,8.29,6.405*s,.014,.75)
    for(let j=0;j<3;j++){
      B(ice,.13,.017,.69,6.87*s,.014,.72*j+.43).rotation.y=.55
      B(ice,.13,.017,.69,7.23*s,.014,.72*j+.43).rotation.y=-.55
    }
  }
  B(dark,18.27,5.95,.36,0,2.97,-5.88,.085)
  for(let i=-5;i<=5;i++){
    const x=i*1.622
    B(ceramic,1.595,5.43,.2,x,2.873,-5.65,.039)
    B(sky,1.595,1.31,.29,x,.78,-5.57)
    B(teal,1.607,.192,.301,x,1.428,-5.57)
    B(blue,1.442,1.087,.14,x,4.706,-5.433,.062)
    for(const y of [4.51,4.901])B(led,1.272,.288,.101,x,y,-5.321,.041)
  }
  B(steel,18.05,.221,.24,0,.16,-5.413)
  B(teal,18.35,.221,1.271,0,5.802,-5.33,.06)
  B(steel,18.39,.128,.16,0,5.662,-4.74,.026)
  for(const s of [-1,1]){
    const x=8.91*s
    B(steel,.422,5.745,3.28,x,2.874,-4.318,.067)
    B(ceramic,.317,5.508,2.964,x-.164*s,2.839,-4.3)
    B(blue,.396,3.02,2.48,x-.168*s,3.497,-4.326,.056)
    for(const dz of [-.786,0,.786])B(led,.13,2.703,.589,x-.371*s,3.509,-4.318+dz,.052)
    B(steel,.476,5.746,.285,x,2.874,-2.682,.045)
    B(teal,.224,5.122,.132,x,2.831,-2.498)
    B(yellow,.58,.935,.577,x,.478,-2.707,.059)
    B(teal,.689,.269,3.392,x,5.793,-4.251,.039)
    B(steel,.198,5.303,.172,3.961*s,2.822,-5.324)
    B(teal,.13,4.76,.161,3.961*s,2.822,-5.222)
  }
  B(dark,6.41,.94,.299,0,4.695,-5.005,.086)
  label(root,'СТС  //  ПОКРАСКА',5.905,.718,0,4.691,-4.847,yellow,dark)
  for(let i=-4;i<=4;i++){
    const x=.805*i
    B(blue,.69,2.11,.16,x,2.817,-5.401)
    for(let k=0;k<8;k++)B(silver,.66,.146,.11,x,1.968+k*.244,-5.303).rotation.x=.31
  }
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
      box(blade,'#79d7d6',.436,.901,.105,.128,.73,0,.048).rotation.set(.08,.38,-.31)
      box(blade,ice,.351,.119,.104,.235,1.096,.034,.02).rotation.set(.08,.38,-.31)
    }
    disc(root,steel,.373,.173,x,y,-4.322)
    disc(root,yellow,.236,.163,x,y,-4.23)
    for(const dx of [-1.46,1.46])for(const dy of [-1.287,1.287])disc(root,silver,.078,.078,x+dx,y+dy,-4.75,8)
    for(let j=-1;j<=1;j++)B(j===0?led:aqua,.572,.117,.11,x+j*.686,1.05,-5.36,.026)
  }
  // Tins on the mixing bench and a mobile compressor with a coiled hose.
  const cans=[orangeRed,yellow,teal,'#506cde',ice]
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
    B(teal,1.906,.305,.123,7.567,.311+j*.367,-.276,.03)
    B(silver,1.301,.042,.117,7.567,.375+j*.367,-.196,.017)
  }
  for(let j=0;j<5;j++)tin(6.91+j%3*.657,1.46,j<3?-1.411:-.697,cans[j])
  for(let j=0;j<3;j++)tin(7.51+j%2*.664,.027,j<2?.356:1.04,cans[(j+1)%5])
  const ax=-7.193,az=-.99
  shadow(root,4.74,2.53,ax,az,.89)
  for(const s of [-1,1]){
    disc(root,dark,.24,.21,ax+s*.789,.253,az+.37)
    disc(root,silver,.111,.095,ax+s*.789,.253,az+.498,10)
    B(steel,.168,.36,.723,ax+s*.785,.327,az)
  }
  B(orangeRed,2.47,.881,.948,ax,.851,az,.386)
  for(const s of [-1,1])B(scarlet,.082,.902,.97,ax+.709*s,.861,az,.147)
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
  shadow(root,14.4,5.81,-.63,-.606,.89)
  shadow(root,10.869,3.884,-.63,-.606,.98)
  buildTruck(base,kit)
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
    box(strip,'#d7e8ee',span,.021,.019,0,.089,.033)
    const film=moving(group(strip))
    box(film,orangeRed,span,.243,.021,0,0,.055)
    box(film,'#ff8960',span,.02,.01,0,.089,.069)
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
      box(layer,[orangeRed,'#ff9065','#ffbd89'][j%3],.038,.047,.131,dx,dy,0).rotation.x=dy*.65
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
