// An enlarged demonstrator for the 12 V lighting circuit. All readings here
// belong to the animation, never to a customer vehicle or a live sensor.
function buildElectrics(room,kit){
  const {T,group,box,cyl,beam,shadow,label,glow,ball,mesh}=kit
  const navy='#23272b',blue='#30527b',red='#a3382a',turquoise='#535e62',cream='#e1dfd4'
  const mint=glow('#9adcaf'),amber=glow('#ffc45b'),white=glow('#fffbee')
  const face=(parent,c,r,h,x,y,z,n=32)=>{
    const part=cyl(parent,c,r,r,h,x,y,z,n)
    part.rotation.x=Math.PI/2
    return part
  }
  kit.room(room)
  kit.shutter(room,4.23,6.12,4.48)
  // Two-post lift. The short and long arms support the car at its sills.
  const lift=group(room,4.23,0,-.282)
  const black='#181b1e',safety='#d6a127'
  for(const s of [-1,1]){
    box(lift,yellow,6.143,.012,.09,0,.009,3.98*s)
    box(lift,yellow,.09,.012,8.05,3.026*s,.009,0)
    const x=2.21*s
    box(lift,black,.76,.119,.97,x,.064,0,.03)
    for(const dx of [-.277,.277])for(const z of [-.386,.386])
      cyl(lift,silver,.046,.046,.054,x+dx,.141,z,6)
    box(lift,black,.449,4.385,.631,x,2.25,0,.022)
    box(lift,steel,.331,4.14,.074,x,2.228,.308)
    box(lift,black,.226,4.093,.036,x,2.233,.36)
    box(lift,black,.545,.184,.731,x,4.467,0,.017)
    cyl(lift,silver,.066,.066,3.799,x-s*.261,2.152,0,12)
    box(lift,navy,.483,.956,.747,x-s*.277,1.377,0,.032)
    box(lift,safety,.296,.073,.761,x-s*.25,1.691,0)
    for(const d of [-1,1]){
      const z=d===1?1.06:-1.17
      cyl(lift,black,.172,.181,.239,x-s*.363,1.148,.255*d,16)
      beam(lift,safety,[x-s*.363,1.083,.255*d],[.926*s,1.083,z],.177,.234,.022)
      cyl(lift,black,.129,.124,.089,.926*s,1.202,z,12)
    }
  }
  box(lift,black,4.5,.248,.433,0,4.45,0,.022)
  box(lift,steel,.37,.693,.267,2.294,1.854,.454,.022)
  for(const y of [1.73,1.988])face(lift,y>1.8?red:mint,.08,.063,2.294,y,.61,12)
  shadow(lift,4.78,8.27,0,0,.87)
  const car=group(lift,0,.925,0)
  car.rotation.y=Math.PI/2
  car.scale.setScalar(1.284)
  car.userData.vehicle=true
  buildCar(car,kit,'#b7bcbf')
  fleetPosition(lift,kit,'electrics',car,0,.754,0,Math.PI,1.17)
  // Spare cable reels and junction boxes on the back wall.
  box(room,navy,5.51,.59,.133,-4.32,4.78,-5.58,.024)
  label(room,'АВТОЭЛЕКТРИКА',4.98,.44,-4.32,4.778,-5.5,cream,navy)
  box(room,steel,7.8,.141,.233,-4.32,3.811,-5.58)
  const coil=new T.TorusGeometry(.466,.059,6,24)
  for(let i=0;i<5;i++){
    const x=-7.55+i*1.194
    box(room,navy,.071,.241,.494,x,3.411,-5.457)
    for(let k=0;k<3;k++){
      const reel=mesh(room,coil,[black,red,blue,black,safety][i],x,2.859,-5.51+k*.1)
      reel.scale.y=1.36
    }
  }
  for(const x of [-1.56,-.63]){
    box(room,silver,.849,1.41,.481,x,2.827,-5.506,.036)
    box(room,cream,.756,1.304,.057,x,2.827,-5.253,.023)
    for(let j=0;j<4;j++)box(room,steel,.513,.029,.018,x,3.107+j*.062,-5.217)
    face(room,navy,.057,.044,x+.237,2.725,-5.202,10)
  }
  // One grounded steel bench supports the demonstrator, scope and fuse board.
  const bench=group(room,-3.69,0,1.294)
  shadow(bench,10.48,6.42,0,0,.87)
  box(bench,'#887361',7.622,.103,4.535,0,1.022,0,.026)
  box(bench,'#373939',7.598,.035,4.502,0,1.083,0)
  for(const x of [-2.856,-.953,.953,2.856]){
    box(bench,black,1.884,.948,4.366,x,.52,0,.032)
    for(let i=0;i<3;i++){
      box(bench,steel,1.817,.286,.063,x,.233+i*.304,2.201)
      box(bench,silver,1.44,.037,.074,x,.294+i*.304,2.254)
    }
  }
  const root=group(bench,0,1.101,0)
  root.scale.setScalar(.41)
  box(root,steel,18.16,5.376,.318,0,2.672,-5.305,.047)
  for(const x of [-8.85,-2.083,3.931,8.85])box(root,navy,.14,5.26,.14,x,2.65,-5.128)
  box(root,navy,18.32,.19,.648,0,5.31,-5.141,.053)
  for(const x of [-6,0,6])box(root,white,4.8,.1,.24,x,5.18,-4.97)
  function badge(text,w,x,y,z,fg=ice,bg=navy){
    box(root,bg,w+.21,.77,.15,x,y,z,.092)
    label(root,text,w,.596,x,y,z+.08,fg,bg)
  }
  badge('ПРЕДОХРАНИТЕЛИ',5.48,-5.2,4.34,-5.04,yellow)
  badge('12 В',1.31,7.36,4.34,-5.04,navy,yellow)
  // Fuse rack and breaker.
  box(root,cream,5.64,2.63,.32,-5.17,2.15,-4.97,.145)
  const fuses=[]
  for(let i=0;i<7;i++){
    const x=-7.55+i*.795
    box(root,steel,.68,1.87,.17,x,2.18,-4.74,.07)
    for(const y of [1.73,2.71])box(root,silver,.46,.24,.31,x,y,-4.59,.05)
    box(root,[orange,turquoise,red,blue,yellow,red,turquoise][i],.44,.75,.32,x,2.21,-4.58,.05)
    box(root,navy,.31,.16,.09,x,1.41,-4.59,.04)
    fuses.push(moving(box(root,mint,.28,.13,.06,x,1.41,-4.52)))
  }
  // Live trace on a gridded scope, made of real links so it also works on CPU.
  box(root,navy,5.21,3.8,.47,1.05,2.93,-4.93,.19)
  box(root,'#172526',4.76,2.7,.11,1.05,2.66,-4.63,.06)
  for(let i=0;i<=10;i++)box(root,'#405457',.018,2.46,.012,-1.2+.45*i,2.66,-4.56)
  for(let i=0;i<=6;i++)box(root,'#405457',4.52,.016,.012,1.05,1.43+.41*i,-4.56)
  label(root,'СИГНАЛ',2,.42,.07,4.33,-4.68,'#9adcaf',navy)
  for(let i=0;i<3;i++)face(root,i===2?mint:teal,.08,.08,2.96-.3*i,4.31,-4.67,10)
  const wave=Array.from({length:42},(_,i)=>moving(box(root,mint,.12,.058,.048,-1.2+(i+.5)*4.5/42,2.6,-4.51)))
  for(const x of [4.51,5.7,6.89,8.05]){
    for(const y of [2.28,3.08]){
      face(root,navy,.339,.28,x,y,-5.02)
      face(root,y===3.08?red:blue,.245,.31,x,y,-4.925)
      face(root,steel,.137,.315,x,y,-4.87)
    }
  }
  // Battery, posts and hold-down straps.
  const battery=group(root,-5.62,.054,.92)
  shadow(battery,7.15,4.64,0,0,.96)
  box(battery,navy,4.82,.35,2.99,0,.19,0,.09)
  box(battery,turquoise,4.52,2.47,2.73,0,1.47,0,.175)
  box(battery,steel,4.8,.48,2.92,0,2.74,0,.095)
  for(const x of [-1.76,1.76]){
    box(battery,navy,.235,2.36,2.78,x,1.48,0,.055)
    const c=x<0?blue:red
    cyl(battery,c,.37,.45,.21,x,3,.54,20)
    cyl(battery,silver,.24,.255,.37,x,3.24,.54,20)
    box(battery,c,.68,.46,.61,x,3.51,.56,.11)
    label(battery,x<0?'−':'+',.36,.35,x,3.51,.871,ice,c)
  }
  for(let i=0;i<6;i++)cyl(battery,'#61666a',.18,.18,.11,-1.8+i*.72,3,-.74,12)
  box(battery,steel,2.48,1.55,.18,0,1.49,1.4,.15)
  label(battery,'АКБ',1.39,.68,-.28,1.82,1.5,cream,steel)
  label(battery,'12 В',1.15,.42,-.35,1.2,1.5,cream,steel)
  beam(battery,yellow,[.93,2.07,1.56],[.51,1.47,1.56],.19,.08)
  box(battery,yellow,.52,.16,.08,.7,1.52,1.56)
  beam(battery,yellow,[.91,1.52,1.56],[.51,.93,1.56],.19,.08)
  // Angled voltmeter, a moving range switch and probe jacks.
  const meter=group(root,-.36,.19,.5)
  meter.rotation.x=-.19
  shadow(root,5.96,4.7,-.36,.45,.89,.061)
  box(root,navy,3.98,.33,2.22,-.36,.215,.5,.097)
  box(meter,yellow,3.77,4.51,1.33,0,2.26,0,.27)
  box(meter,navy,3.3,4.15,.24,0,2.23,.64,.193)
  box(meter,'#bec9ae',2.93,1.19,.16,0,3.43,.782,.094)
  const digits=['12,6 В','12,3 В','13,9 В'].map(text=>moving(label(meter,text,2.64,.87,0,3.44,.875,'#242e22','#bec9ae')))
  for(let i=-1;i<=1;i++)box(meter,[teal,orange,blue][i+1],.71,.23,.17,i*.97,2.51,.815,.056)
  face(meter,steel,.76,.15,0,1.5,.87)
  const knob=moving(group(meter,0,1.5,.965))
  face(knob,dark,.58,.21,0,0,0)
  box(knob,silver,.28,1.04,.24,0,0,.145,.09)
  box(knob,yellow,.23,.21,.08,0,.35,.29)
  for(let i=-4;i<=4;i++)box(meter,ice,.052,.11,.06,Math.sin(i*.48)*.669,1.5+Math.cos(i*.48)*.669,.97).rotation.z=-i*.48
  for(const sign of [-1,1]){
    face(meter,sign===1?red:blue,.28,.24,sign*1.044,.63,.89)
    face(meter,steel,.166,.25,sign*1.044,.63,1.02)
  }
  // Headlight test fixture with a row of sequential amber indicators.
  const lamp=group(root,5.19,.063,.76)
  shadow(lamp,7.01,4.6,0,0,.88)
  box(lamp,steel,5.53,.39,2.98,0,.21,0,.08)
  for(const x of [-1.92,1.92])box(lamp,silver,.41,1.35,.96,x,.94,0,.07)
  box(lamp,navy,5.63,2.85,1.66,0,2.11,0,.38)
  box(lamp,'#51575e',5.29,2.45,.32,0,2.11,.744,.23)
  const reflectors=[]
  for(const x of [-1.19,1.19]){
    face(lamp,navy,1.047,.18,x,2.32,.93)
    face(lamp,silver,.92,.21,x,2.32,.984)
    face(lamp,'#bec5c9',.798,.235,x,2.32,1.012)
    face(lamp,'#464f59',.599,.26,x,2.32,1.026)
    const bulb=moving(group(lamp,x,2.32,1.19))
    face(bulb,white,.727,.135,0,0,0,32)
    face(bulb,glow('#fffcec'),.57,.156,0,0,.02,32)
    reflectors.push(bulb)
    ball(lamp,white,.14,.085,.045,x-.37,2.71,1.33)
  }
  const blink=[]
  for(let i=0;i<9;i++){
    box(lamp,'#9b4805',.44,.2,.24,-2.14+i*.535,1.146,.914,.046)
    blink.push(moving(box(lamp,amber,.425,.196,.1,-2.14+i*.535,1.146,1.073,.04)))
  }
  // Insulated leads and travelling current pulses.
  const pulses=[]
  function lead(c,points){
    const curve=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)))
    mesh(root,new T.TubeGeometry(curve,42,.108,8,false),c,0,0,0)
    for(let i=0;i<6;i++)pulses.push({curve,phase:i/6,bead:moving(ball(root,c===blue?white:amber,.138,.138,.138,0,0,0))})
  }
  lead(red,[[-3.86,3.57,1.51],[-2.8,3.16,2.41],[-2.06,1.04,3.3],[-1.09,.29,3.79],[.5,.35,3.05],[.68,1.03,1.51]])
  lead(blue,[[-7.38,3.56,1.52],[-7.31,3.28,2.67],[-6.85,.64,3.73],[-5.65,.24,4.08],[-2.92,.29,4.26],[-1.46,.53,3.17],[-1.4,1.04,1.51]])
  lead(red,[[.68,1.04,1.51],[1.56,.69,2.99],[3.58,.24,3.42],[5.16,.65,2.62],[5.15,.86,1.33]])
  lead(blue,[[5.71,.86,1.36],[5.55,.41,3.34],[3.31,.27,4.21],[.31,.21,4.36],[-1.16,.41,3.93],[-1.4,1.04,1.51]])
  return {
    views:{all:[0,2.18,0,-.29,.43,22.58,14],battery:[-5.83,1.888,1.925,-.54,.35,3.54,2.27],
      meter:[-3.842,2.065,1.634,-.24,.23,3.28,2.399],lights:[-1.607,1.901,1.749,.32,.26,3.444,2.247]},
    animate(t){
      const seconds=t%9,mode=seconds<3?0:seconds<6?1:2
      digits.forEach((item,i)=>{item.visible=i===mode})
      knob.rotation.z=.92*Math.cos(Math.PI*2*t/9)
      fuses.forEach((item,i)=>{item.visible=(seconds*3+i)%7<5.68})
      blink.forEach((item,i)=>{item.visible=((t+.08)%1.5)*9>i&&t%1.5<1.12})
      reflectors[0].visible=mode!==1;reflectors[1].visible=mode===2||seconds<2
      for(const {curve,phase,bead} of pulses)curve.getPointAt((t/3+phase)%1,bead.position)
      const amplitude=[.55,.8,.67][mode]
      const signal=i=>amplitude*Math.tanh(3*Math.sin((i/14-t/3)*Math.PI*2))
      wave.forEach((segment,i)=>{
        const a=signal(i),b=signal(i+1),w=4.5/42
        segment.position.y=2.64+(a+b)*.5
        segment.rotation.z=Math.atan2(b-a,w)
        segment.scale.x=Math.hypot(w,b-a)/.112
      })
    }
  }
}
