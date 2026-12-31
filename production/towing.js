function buildTowing(root,kit){
  const {T,group,box,cyl,mesh,label,glow,shadow}=kit
  const road='#71787c',line='#e3ded2',curb='#acb0ac',navy='#272b2e',amber=yellow,rose='#b64837'
  const center=.28,truckX=-4.06,edge=truckX+4.25,rise=1.4,run=4.88,slope=rise/run,angle=Math.atan(slope)
  const b=(...args)=>box(root,...args)
  // The entire manoeuvre takes place in the marked loading bay.
  kit.room(root)
  for(const s of [-1,1]){
    kit.shutter(root,5.33*s,5.37,4.59)
    for(const x of [2.28,8.34]){
      cyl(root,navy,.192,.192,.084,x*s,.046,-5.103)
      cyl(root,amber,.107,.107,1.116,x*s,.633,-5.103)
      for(const y of [.743,1.004])cyl(root,navy,.112,.112,.106,x*s,y,-5.103)
    }
    b(amber,17.31,.012,.088,0,.009,center+s*2.568)
    b(amber,.088,.012,5.22,s*8.637,.009,center)
    b(steel,4.51,.18,.341,s*5.33,5.216,-5.587,.016)
    b(glow('#fff7e2'),4.29,.106,.227,s*5.33,5.174,-5.48)
  }
  for(const x of [-6.4,0,6.4]){
    b(amber,1.57,.011,.106,x,.009,4.364)
    for(const s of [-1,1])b(amber,.747,.011,.102,x-.497,.009,4.364+s*.2).rotation.y=-s*.563
  }
  // Tow straps, snatch blocks and a workbench between the two doors.
  b(navy,3.83,.56,.117,0,4.75,-5.637,.018)
  label(root,'ЭВАКУАЦИЯ',3.31,.413,0,4.75,-5.566,ice,navy)
  b(steel,3.54,1.804,.153,0,2.533,-5.61,.044)
  for(const y of [1.737,3.393])b(navy,3.62,.079,.153,0,y,-5.493)
  const loop=new T.TorusGeometry(.24,.041,6,24)
  for(let i=0;i<5;i++){
    const x=(i-2)*.656
    const strap=[amber,rose,curb,navy,amber][i]
    b(silver,.084,.162,.29,x,3.106,-5.408)
    const ring=mesh(root,loop,strap,x,2.624,-5.341)
    ring.scale.y=1.94
    b(navy,.209,.266,.117,x-.24,2.586,-5.286,.026)
    b(silver,.153,.151,.062,x-.24,2.592,-5.208)
  }
  shadow(root,5,1.93,0,-4.942)
  b(navy,3.56,1.22,1.068,0,.64,-4.98,.045)
  b('#967c61',3.68,.112,1.193,0,1.31,-4.98,.027)
  for(const x of [-.85,.85])for(let i=0;i<4;i++){
    b(steel,1.652,.266,.081,x,.266+i*.282,-4.42)
    b(silver,1.28,.034,.064,x,.335+i*.282,-4.352)
  }
  // Safety cones and striped barriers mark the exclusion zone.
  for(const [x,z] of [[-8.15,2.023],[-5.21,2.023],[-2.2,2.023],[1.17,2.023],[4.46,2.023],[7.547,2.023],[4.26,-1.383],[7.78,-1.394]]){
    shadow(root,.93,.687,x,z)
    b(navy,.384,.075,.384,x,.047,z,.031)
    cyl(root,'#bb5126',.047,.162,.491,x,.312,z,10)
    cyl(root,line,.084,.107,.102,x,.367,z,10)
  }
  for(const x of [-1.854,6.17]){
    const z=-1.506
    for(const s of [-1,1]){
      b(navy,.277,.089,.42,x+s*.718,.065,z,.025)
      b(navy,.079,.689,.084,x+s*.718,.391,z)
    }
    b(line,1.916,.363,.122,x,.562,z,.025)
    for(let i=-3;i<=3;i++)b(rose,.122,.376,.018,x+i*.262,.562,z+.067).rotation.z=-.36
  }
  shadow(root,11.47,4.224,truckX,center,.91)
  shadow(root,9.23,3.063,truckX,center,.97)
  const signal=buildTruck(group(root,truckX,0,center),kit)
  // Matched channels. Their top faces and the bed meet at the same elevation.
  const length=Math.hypot(run,rise)
  for(const s of [-1,1]){
    const z=center+s*.687,rail=group(root,edge,rise,z)
    rail.rotation.z=-angle
    shadow(root,run+1.22,1.672,edge+run/2,z,.892)
    box(rail,navy,length,.126,.59,length/2,-.091,0)
    box(rail,road,length,.032,.57,length/2,-.019,0)
    for(const side of [-1,1])box(rail,amber,length,.114,.046,length/2,-.05,side*.286)
    for(let i=0;i<25;i++){
      const u=(i+.5)*length/25
      box(rail,curb,.067,.021,.526,u,-.008,0)
      for(const side of [-1,1])box(rail,navy,.079,.01,.101,u-.089,-.002,side*.122)
    }
    b(navy,.274,.033,.663,edge+run,.018,z,.014)
  }
  // Reversible drum, roller fairlead, two rope spans and a tow eye.
  const wx=truckX-1.11,spool=moving(group(root,wx,1.687,center))
  b(navy,.753,.102,1.392,wx,1.45,center,.041)
  for(const s of [-1,1]){
    b(amber,.458,.403,.108,wx,1.693,center+s*.52,.034)
    cyl(spool,navy,.225,.225,.082,0,0,s*.422,20).rotation.x=Math.PI/2
    cyl(spool,navy,.116,.116,.24,0,0,s*.532,12).rotation.x=Math.PI/2
    box(spool,amber,.152,.037,.021,0,0,s*.654)
  }
  cyl(spool,steel,.155,.155,.789,0,0,0,16).rotation.x=Math.PI/2
  for(let i=-5;i<=5;i++)cyl(spool,'#858988',.161,.161,.041,0,0,i*.063,16).rotation.x=Math.PI/2
  cyl(root,navy,.055,.055,.481,edge,1.426,center,12).rotation.x=Math.PI/2
  for(const s of [-1,1])cyl(root,amber,.066,.066,.049,edge,1.426,center+s*.227,12).rotation.x=Math.PI/2
  const spans=[0,1].map(()=>{
    const rail=moving(group(root))
    box(rail,navy,1,.041,.045,0,0,0)
    box(rail,'#ddbd77',1,.027,.039,0,.012,.007)
    return rail
  })
  function span(o,x,y,x2,y2){
    o.scale.x=Math.hypot(x2-x,y2-y)
    o.position.set((x+x2)/2,(y+y2)/2,center)
    o.rotation.z=Math.atan2(y2-y,x2-x)
  }
  const car=moving(group(root)),example=group(car),roll=buildCar(example,kit,'#8e372c')
  fleetPosition(car,kit,'towing',example,0,.047,0,Math.PI/2,.779)
  car.userData.vehicle=true
  box(car,amber,.114,.061,.077,-1.977,.403,0,.018)
  const eye=mesh(car,new T.TorusGeometry(.056,.018,6,12),amber,-2.057,.403,0)
  const shade=moving(shadow(root,5.44,2.622,0,center,.99))
  // Keep the tyres tangent to each plane. Their centres trace a radius at
  // the top edge. Solve the rigid wheelbase against both contact heights.
  const radius=.33,axle=1.226
  function axleHeight(x){
    const dx=x-edge
    if(dx<0)return rise+radius
    if(dx<radius*Math.sin(angle))return rise+Math.sqrt(radius*radius-dx*dx)
    return Math.max(radius,rise-dx*slope+radius/Math.cos(angle))
  }
  const views={
    all:[0,2.16,0,-.32,.42,22.58,14.4],
    truck:[-3.63,1.43,center,-.63,.37,11.19,6.64],
    winch:[wx+.712,1.86,center,.716,.645,5.085,3.1],
    car:[4,1.12,center,-.409,.35,7.98,4.68]
  }
  const hook=new T.Vector3()
  function animate(t){
    const phase=(t+1.15)%18
    signal(phase*14*Math.PI*2/(18*5))
    const loading=smooth(phase/7.56)-smooth((phase-9)/7.56)
    const x=6.548-9.155*loading
    let pitch=0,left,right
    for(let i=0;i<5;i++){
      const half=axle*Math.cos(pitch)
      left=axleHeight(x-half);right=axleHeight(x+half)
      pitch=Math.asin((right-left)/(2*axle))
    }
    car.position.set(x+radius*Math.sin(pitch),(left+right)*.5-radius*Math.cos(pitch),center)
    car.rotation.z=pitch
    shade.position.x=x
    views.car[0]=x;views.car[1]=car.position.y+.824
    const travel=6.548-x+clamp((edge+run-x)/run)*(length-run)
    roll(travel)
    car.updateMatrix()
    hook.copy(eye.position).applyMatrix4(car.matrix)
    const exit=1.848
    const h=exit+(hook.y-exit)*(edge-wx)/(hook.x-wx)
    const bends=hook.x>edge&&h<1.497
    span(spans[0],wx,exit,bends?edge:hook.x,bends?1.497:hook.y)
    spans[1].visible=bends
    if(bends)span(spans[1],edge,1.497,hook.x,hook.y)
    spool.rotation.z=-(spans[0].scale.x+(bends?spans[1].scale.x:0))/.161
  }
  return {animate,views}
}
