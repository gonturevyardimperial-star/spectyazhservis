function buildTowing(root,kit){
  const {T,group,box,cyl,mesh,beam,label,glow,shadow}=kit
  const asphalt='#536b82',road='#758ba0',line='#f6faf1',curb='#bcccd4',navy='#163348',amber='#ffba14',rose='#ff6044',green='#4bb794'
  const center=.28,truckX=-4.06,edge=truckX+4.25,rise=1.4,run=4.88,slope=rise/run,angle=Math.atan(slope)
  const b=(...args)=>box(root,...args)
  // A cutaway city street, with a closed working lane and a footpath.
  b(navy,18,.63,12,0,-.478,0,.153)
  b(road,17.984,.267,11.971,0,-.241,0,.057)
  b(asphalt,17.97,.2,11.944,0,-.1,0,.04)
  for(let i=0;i<21;i++)b(i%2?navy:amber,.827,.156,.016,-8.25+i*.826,-.522,5.999).rotation.z=-.42
  for(const z of [-2.129,2.447,5.624]){
    for(let x=-8.23;x<8.5;x+=1.814)b(line,1.029,.007,.084,x,.004,z)
  }
  for(const x of [-6.4,0,6.4]){
    b(line,1.57,.009,.139,x,.006,4.14)
    for(const s of [-1,1])b(line,.747,.009,.134,x-.497,.007,4.14+s*.2).rotation.y=-s*.563
  }
  b(curb,17.93,.182,2.89,0,.087,-4.5,.04)
  for(let i=-9;i<9;i++){
    b(i%2?'#f4f3e7':'#9daebd',.98,.205,.226,i+.5,.102,-3.099,.02)
    b('#849cac',.027,.007,2.5,i+.5,.178,-4.5)
  }
  for(const x of [-6.49,4.27]){
    b(navy,.674,.009,.387,x,.006,-2.729)
    for(let i=-3;i<=3;i++)b(road,.042,.012,.345,x+i*.085,.011,-2.729)
  }
  // Facades, roof trim, planters and a short raised park.
  function building(x,w,floors,c,trim){
    const z=-5.175,h=1.32*floors+.19
    b(c,w,h,1.48,x,.18+h/2,z,.046)
    b(trim,w+.12,.205,1.59,x,.18+h,z,.026)
    b(navy,w+.02,.249,.12,x,.304,z+.74)
    b(trim,w*.31,.47,.72,x+w*.16,h+.468,z)
    b(navy,w*.34,.075,.766,x+w*.16,h+.712,z)
    const cols=Math.floor(w/.99)
    for(let j=0;j<floors;j++){
      const y=1.07+j*1.309
      for(let i=0;i<cols;i++){
        const dx=x+(i-(cols-1)/2)*(w-.286)/cols
        b(trim,.737,.86,.089,dx,y,-4.441)
        b((i+j)%3?'#7db8d3':'#f9d99b',.587,.724,.045,dx,y,-4.376)
        b(trim,.621,.043,.041,dx,y+.055,-4.34)
        b('#fff6de',.787,.08,.173,dx,y-.422,-4.375)
      }
      for(const s of [-1,1]){
        b(trim,.081,.817,.756,x+s*w/2,y,z)
        b('#8dc2d9',.046,.686,.628,x+s*(w/2+.042),y,z)
      }
    }
    if(floors>2){
      b(trim,w+.165,.143,.668,x,1.68,-4.167).rotation.x=.23
      for(let i=0;i<cols;i++)b('#faf1d5',w*.444/cols,.161,.677,x+(i-(cols-1)/2)*w/cols,1.681,-4.167).rotation.x=.23
    }
  }
  building(-6.77,3.46,3,'#f9bd71','#8d5362')
  building(-3.17,3.32,2,'#bbdee3','#355575')
  building(6.88,3.765,3,'#78c9c4','#246c82')
  b('#53766d',6.224,.16,1.873,1.687,.219,-4.988,.071)
  b('#a3d97d',6.13,.068,1.8,1.687,.309,-4.988,.033)
  const leaves=new T.IcosahedronGeometry(1,0)
  function crown(x,y,z,r,c,h=1.1){
    const node=mesh(root,leaves,c,x,y,z)
    node.scale.set(r,r*h,r);node.rotation.y=x*3
  }
  for(const [x,z,r] of [[-8.061,-3.666,.722],[-4.892,-3.68,.64],[-.91,-4.841,.94],[.633,-5.22,.733],[3.978,-4.783,1.027],[7.98,-3.66,.657]]){
    cyl(root,'#704f42',r*.098,r*.161,2*r,x,.272+r,z,9)
    crown(x,2.735*r,z,r,'#31997c',1.208)
    crown(x-.325*r,3.208*r,z+.093,r*.776,'#84ce77')
    crown(x+.374*r,2.718*r,z+.232,r*.728,'#55bc82')
    shadow(root,r*2.7,r*2.64,x,z,.59,x>-2&&x<5?.35:.212)
  }
  for(let i=0;i<10;i++)crown(-1+i*.58,.56,-4.4,.455,i%2?green:'#75c879',.82)
  for(const x of [-6.19,6.265]){
    const z=-3.437
    cyl(root,navy,.093,.146,.529,x,.47,z,10)
    cyl(root,navy,.054,.084,3.707,x,2.115,z,12)
    beam(root,navy,[x,3.91,z],[x,4.251,z+1.172],.103)
    b(navy,.432,.142,.94,x,4.237,z+1.432,.056)
    b(glow('#fff2bc'),.362,.04,.765,x,4.16,z+1.422)
  }
  for(const x of [-.358,2.924])cyl(root,navy,.046,.048,2.7,x,1.603,-3.891,10)
  b(navy,4.37,.972,.162,1.278,2.724,-3.876,.061)
  label(root,'ЭВАКУАЦИЯ',4.126,.746,1.278,2.73,-3.787,amber,navy)
  // Safety cones and striped roadside barriers.
  for(const [x,z] of [[-8.15,2.023],[-5.21,2.023],[-2.2,2.023],[1.17,2.023],[4.46,2.023],[7.547,2.023],[4.26,-1.383],[7.78,-1.394]]){
    shadow(root,.93,.687,x,z)
    b(navy,.384,.075,.384,x,.047,z,.031)
    cyl(root,orange,.047,.162,.491,x,.312,z,10)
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
  for(let i=-5;i<=5;i++)cyl(spool,'#819eb1',.161,.161,.041,0,0,i*.063,16).rotation.x=Math.PI/2
  cyl(root,navy,.055,.055,.481,edge,1.426,center,12).rotation.x=Math.PI/2
  for(const s of [-1,1])cyl(root,amber,.066,.066,.049,edge,1.426,center+s*.227,12).rotation.x=Math.PI/2
  const spans=[0,1].map(()=>{
    const rail=moving(group(root))
    box(rail,navy,1,.041,.045,0,0,0)
    box(rail,'#ffdb68',1,.027,.039,0,.012,.007)
    return rail
  })
  function span(o,x,y,x2,y2){
    o.scale.x=Math.hypot(x2-x,y2-y)
    o.position.set((x+x2)/2,(y+y2)/2,center)
    o.rotation.z=Math.atan2(y2-y,x2-x)
  }
  const car=moving(group(root)),roll=buildCar(car,kit)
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
    all:[0,1.74,0,-.32,.42,22.58,14.4],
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
