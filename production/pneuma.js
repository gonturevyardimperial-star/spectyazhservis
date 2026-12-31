function buildPneuma(root,kit){
  const {T,box,cyl,ball,beam,group,glow,mesh,label,shadow}=kit
  const ink='#11293c',rubber='#192b38',rim='#364e5e',blue='#125c99',aqua='#04cbbe',mint='#99ffdd'
  const gold='#ffbe22',hot='#ff5026',navy='#264e6c',grey='#7f9cac',white='#eaf8ff',red='#f1372b'
  const pi=Math.PI,tau=2*pi
  const rotor=(p,...args)=>moving(group(p,...args))
  const led=glow('#c8ffff'),lime=glow('#84ffd2')
  const face=(p,c,r,l,x,y,z,n=20)=>{
    const part=cyl(p,c,r,r,l,x,y,z,n)
    part.rotation.x=pi/2;return part
  }
  const alongX=(p,c,r,l,x,y,z,n=20)=>{
    const part=cyl(p,c,r,r,l,x,y,z,n)
    part.rotation.z=pi/2;return part
  }
  function hose(p,c,r,...pts){
    const path=new T.CatmullRomCurve3(pts.map(v=>new T.Vector3(...v)))
    mesh(p,new T.TubeGeometry(path,pts.length*4,r,7,false),c,0,0,0)
  }
  function hazard(p,x,y,z,w){
    box(p,ink,w,.28,.05,x,y,z)
    for(let i=0;i<Math.floor(w/.33);i++)box(p,gold,.159,.295,.018,x-w*.5+.17+i*.33,y,z+.035).rotation.z=-.42
  }
  // An open cutaway bay with service channels and colour-coded air lines.
  box(root,ink,18.48,.5,12.48,0,-.39,0,.125)
  box(root,blue,18.36,.17,12.36,0,-.18,0,.06)
  box(root,'#a4bfce',18.26,.15,12.26,0,-.075,0,.04)
  for(let i=-8;i<=8;i+=2)box(root,'#829fb2',.019,.008,12,i,0,0)
  for(let i=-5;i<=5;i+=2)box(root,'#829fb2',18,.008,.019,0,0,i)
  for(const x of [-7,0,7])hazard(root,x,-.38,6.25,2.4)
  box(root,'#6589a0',17.9,.012,1.52,0,.006,4.87)
  for(const z of [4,5.74])box(root,'#fff697',17.9,.012,.09,0,.007,z)
  for(const x of [-7.35,-5.7,5.7,7.35])for(let i=-1;i<2;i++)
    box(root,white,.245,.02,1.12,x+.38*i,.012,4.87).rotation.y=-.23
  box(root,navy,18.2,5.55,.29,0,2.755,-5.92,.1)
  box(root,'#98b9ce',17.96,2.27,.23,0,2.64,-5.73)
  for(let i=-8;i<=8;i++){
    box(root,'#799db7',.048,2.22,.04,i,2.64,-5.6)
    box(root,ink,.98,1.34,.12,i,4.57,-5.7)
    box(root,led,.84,1.195,.035,i,4.57,-5.61)
    box(root,navy,.88,.06,.08,i,4.49,-5.56)
  }
  for(const x of [-8.78,-4.41,4.41,8.78]){
    box(root,ink,.38,5.61,.39,x,2.8,-5.48)
    box(root,blue,.14,5.59,.055,x,2.8,-5.265)
    box(root,gold,.58,1.1,.61,x,.55,-5.4,.05)
  }
  box(root,ink,18.3,.24,.68,0,5.46,-5.62)
  for(const x of [-6.6,6.6]){
    box(root,ink,3.8,.22,.52,x,5.34,-5.17)
    box(root,led,3.58,.129,.4,x,5.27,-5.05)
  }
  for(const [y,c] of [[1.14,aqua],[1.56,hot],[3.77,gold]]){
    alongX(root,c,.092,17.4,0,y,-5.28,12)
    for(const x of [-7.4,-5.45,-2.16,2.16,5.45,7.4])alongX(root,ink,.123,.14,x,y,-5.28,12)
  }
  box(root,blue,8.1,1.28,.25,0,4.76,-5.22,.09)
  label(root,'ПНЕВМОПОДВЕСКА',7.29,.89,0,4.78,-5.077,white,blue)
  for(const s of [-1,1]){
    box(root,aqua,.073,.96,.08,3.84*s,4.76,-5.06)
    const cabinet=group(root,s*3.48,0,-4.51)
    shadow(cabinet,3.02,1.95,0,0)
    box(cabinet,ink,2.48,1.93,1.12,0,.98,0,.08)
    box(cabinet,s<0?blue:teal,2.3,1.58,.116,0,1.02,.58)
    for(let j=0;j<4;j++){
      box(cabinet,ink,2.3,.048,.045,0,.53+j*.36,.64)
      box(cabinet,silver,1.27,.075,.09,0,.41+j*.36,.68)
    }
    for(let j=0;j<3;j++){
      cyl(cabinet,grey,.231,.231,.37,j*.56-.56,2.126,0,12)
      cyl(cabinet,ink,.19,.19,.04,j*.56-.56,2.311,0,12)
    }
  }
  // The wheel plates reciprocate under the tyres to simulate road input.
  shadow(root,13,7.4,0,.56,.97)
  box(root,ink,9.3,.33,5.1,0,.184,.54,.07)
  box(root,navy,9.13,.093,4.96,0,.39,.54,.04)
  box(root,aqua,9.05,.118,.053,0,.204,3.103)
  for(const s of [-1,1]){
    hazard(root,3.29*s,.256,3.146,2.24)
    box(root,ink,1.56,.063,4.79,3.38*s,.452,.54)
    for(const dx of [-.78,.78])box(root,gold,.083,.05,4.82,3.38*s+dx,.45,.54)
    for(let j=0;j<5;j++)box(root,grey,.16,.03,2.45,s*(.42+.4*j),.46,.75)
  }
  const axle=rotor(root,0,1.96,.79),frame=rotor(root,0,4.2,.79)
  alongX(axle,ink,.25,6.94,0,0,0,20)
  ball(axle,navy,.82,.648,.63,0,0,0)
  face(axle,ink,.574,.35,0,0,.483)
  face(axle,grey,.515,.085,0,0,.68)
  face(axle,blue,.381,.127,0,0,.705)
  face(axle,ink,.189,.18,0,0,.754,8)
  for(let i=0;i<10;i++)face(axle,ink,.047,.067,.446*Math.cos(i*tau/10),.446*Math.sin(i*tau/10),.74,6)
  const springs=rotor(axle,0,.44,0),feeds=rotor(axle,0,.44,0)
  const profile=[]
  for(let l=0;l<3;l++)for(let j=0;j<=6;j++){
    const a=pi*(j/6-.5)
    profile.push(new T.Vector2(.508+.256*Math.cos(a),(l+.5+.48*Math.sin(a))/3))
  }
  const convolutions=new T.LatheGeometry(profile,24)
  for(const s of [-1,1]){
    const x=1.48*s,wx=3.38*s
    box(axle,blue,1.37,.157,2.88,wx,-1.23,0,.036)
    for(const t of [-1,1])box(axle,gold,1.38,.2,.17,wx,-1.11,1.22*t,.038)
    box(root,ink,1.15,.08,2.64,wx,.478,.79)
    for(const t of [-1,1])cyl(axle,silver,.24,.24,.58,wx,-1.574,t*.78)
    alongX(axle,rubber,1.112,.955,wx,0,0,32)
    for(let i=0;i<28;i++){
      const a=i*tau/28
      box(axle,rim,.942,.112,.187,wx,1.093*Math.cos(a),1.093*Math.sin(a)).rotation.x=a
    }
    for(const [c,r,d,l] of [[rubber,1.009,.465,.128],[rim,.843,.502,.087],[ice,.75,.534,.079],[grey,.637,.573,.072],[ink,.431,.601,.062],[gold,.263,.69,.153]])
      alongX(axle,c,r,l,wx+s*d,0,0,28)
    for(let i=0;i<8;i++){
      const a=i*tau/8
      for(const [c,d,r,l] of [[ink,.537,.091,.616],[white,.34,.047,.64]])
        alongX(axle,c,r,.07,wx+s*l,Math.sin(a)*d,Math.cos(a)*d,8)
    }
    alongX(axle,grey,.36,.19,2.61*s,0,0)
    box(axle,blue,1.66,.25,1.32,x,.25,0,.07)
    cyl(axle,ink,.724,.603,.135,x,.38,0,24)
    mesh(springs,convolutions,teal,x,0,0)
    for(let i=0;i<=3;i++){
      cyl(springs,ink,.555,.555,.048,x,i/3,0,24)
      if(i<3)cyl(springs,mint,.765,.765,.023,x,(i+.5)/3-.034,0,24)
    }
    cyl(frame,ink,.69,.752,.144,x,-.064,0,24)
    box(frame,gold,1.57,.196,1.57,x,.075,0,.054)
    box(frame,blue,.48,.465,3.79,x,.356,0,.052)
    for(const dx of [-.54,.54])for(const dz of [-.55,.55])cyl(frame,ink,.08,.08,.069,x+dx,.207,dz,6)
    // Telescoping dampers and polished rods.
    cyl(axle,orange,.173,.173,1.1,2.43*s,.636,0)
    cyl(axle,ink,.196,.196,.082,2.43*s,1.179,0)
    cyl(springs,ice,.092,.092,1.14,2.43*s,.57,0)
    box(frame,ink,.51,.23,.49,2.43*s,.102,0,.046)
    // Flexible supply loops scale vertically with the bellows.
    hose(springs,s<0?hot:gold,.060,[x,1,-.28],[x,1,-.97],[.77*s,.85,-1.21],[.65*s,.61,-1.11],[.65*s,.28,-1.11],[.55*s,0,-1.23])
    hose(feeds,s<0?hot:gold,.069,[.55*s,0,-1.23],[.5*s,-.21,-1.46],[.54*s,-.65,-1.47],[.94*s,-1,-1.45])
    cyl(root,ink,.168,.192,.191,.94*s,.524,-.66,8)
    cyl(frame,ink,.132,.132,.205,x,.304,.548)
    hose(frame,s<0?hot:gold,.071,[x,.36,.55],[x,.67,.55],[x*.87,.844,.5],[.4*s,.838,.35],[.27*s,.37,.31])
  }
  for(const z of [-1.794,1.794]){
    box(frame,ink,3.76,.443,.212,0,.356,z,.033)
    box(frame,gold,3.6,.324,.05,0,.356,z+Math.sign(z)*.114,.01)
    for(const x of [-1.59,1.59])face(frame,ink,.09,.08,x,.356,z+Math.sign(z)*.15,8)
  }
  box(frame,blue,5.22,.23,.462,0,.211,0)
  box(frame,navy,.8,.408,.835,0,.383,0,.068)
  for(const s of [-1,1])face(frame,ice,.11,.14,.18*s,.39,.402,8)
  label(frame,'AIR  //  02',1.96,.3,0,.355,1.945,ink,gold)
  // Large front-facing mechanical gauge and valve station.
  const gauge=group(root,-6.47,0,-.4)
  gauge.rotation.y=.098
  shadow(gauge,4.2,4,0,0)
  box(gauge,ink,3.74,.215,2.36,0,.12,0,.053)
  box(gauge,blue,3.43,2.27,1.52,0,1.26,0,.135)
  box(gauge,ink,3.12,.84,.127,0,.822,.743,.064)
  for(let i=-1;i<=1;i++)for(let j=0;j<3;j++)box(gauge,navy,.67,.08,.12,i*.9,.611+j*.182,.823)
  box(gauge,gold,3.65,.21,1.71,0,2.39,0,.063)
  for(const [r,c,z,d] of [[1.68,ink,.03,.69],[1.589,grey,.334,.36],[1.488,ink,.49,.21],[1.373,white,.6,.056]])
    face(gauge,c,r,d,0,3.93,z,40)
  const angle=v=>pi*(.77-1.54*v)
  for(let i=0;i<=32;i++){
    const a=angle(i/32),r=i%4?1.18:1.13
    box(gauge,i<7?blue:i<=25?teal:red,.084,i%4?.118:.246,.043,-Math.sin(a)*r,3.93+Math.cos(a)*r,.657).rotation.z=a
  }
  for(let i=0;i<=4;i++){
    const a=angle(i/4)
    label(gauge,String(i*2),.269,.302,-Math.sin(a)*.821,3.93+Math.cos(a)*.821,.661,ink,'transparent')
  }
  label(gauge,'БАР',.6,.249,0,3.29,.664,ink,'transparent')
  const needle=rotor(gauge,0,3.93,.693)
  box(needle,red,.111,1.34,.055,0,.385,0,.022)
  face(gauge,ink,.172,.12,0,3.93,.75)
  face(gauge,gold,.094,.079,0,3.93,.837)
  for(let i=-1;i<=1;i++){
    face(gauge,ink,.26,.18,i*.95,1.771,.817)
    face(gauge,[red,lime,gold][i+1],.176,.18,i*.95,1.771,.954)
  }
  hose(root,hot,.096,[-6.32,.56,.482],[-6.32,.2,1.43],[-5.37,.16,2.08],[-4.92,.16,.38],[-4.9,.14,-2.13],[-2.8,.13,-2.3],[-.94,.13,-1.69])
  // Pressure vessel and compressor, exposed flywheel with a visible eccentric.
  const tank=group(root,6.73,0,-2.57)
  shadow(tank,4,4,0,0)
  cyl(tank,ink,1.11,1.16,.23,0,.133,0,24)
  cyl(tank,hot,1.002,1.002,3.02,0,2.27,0,28)
  for(const s of [-1,1]){
    ball(tank,hot,1,.554,1,0,2.27+s*1.505,0)
    cyl(tank,ink,1.023,1.023,.136,0,2.27+s*1.27,0,28)
    cyl(tank,gold,1.037,1.037,.048,0,2.27+s*1.18,0,28)
    box(tank,navy,.365,.599,.492,s*.66,.424,0,.025)
  }
  box(tank,ink,1.303,.583,.142,0,2.43,.95,.095)
  label(tank,'ВОЗДУХ',1.17,.336,0,2.438,1.033,white,ink)
  cyl(tank,ink,.227,.232,.319,0,4.38,0)
  cyl(tank,gold,.13,.13,.339,0,4.648,0)
  cyl(tank,red,.387,.387,.106,0,4.812,0)
  hose(root,gold,.103,[6.73,4.563,-2.57],[5.45,4.55,-2.52],[5.24,2.38,-2.51],[5.27,.245,-2.46],[3.72,.15,-2.41],[.7,.139,-1.7])
  const pump=group(root,6.85,0,1.95)
  pump.rotation.y=-.44
  shadow(pump,4.27,3.67,0,0,.94)
  box(pump,ink,3.45,.29,2.27,0,.167,0,.062)
  box(pump,blue,3.36,.23,2.15,0,.379,0,.044)
  box(pump,teal,2.54,.87,1.246,0,.897,0,.116)
  for(const s of [-1,1]){
    const head=group(pump,s*.68,1.17,0)
    head.rotation.z=-s*.47
    cyl(head,ink,.447,.443,1,0,.5,0)
    for(let i=0;i<5;i++)cyl(head,grey,.53,.53,.065,0,.183+.166*i,0,12)
    cyl(head,ink,.351,.354,.222,0,1.062,0)
    cyl(head,gold,.431,.431,.163,0,1.204,0)
    face(head,white,.086,.084,0,.887,.463)
  }
  hose(root,orange,.119,[6.04,1.72,1.72],[5.344,1.62,.525],[5.12,.773,-.94],[5.55,.73,-2.6],[6.68,1.45,-2.56])
  const wheel=rotor(pump,0,1.24,.879)
  face(wheel,ink,.886,.246,0,0,0,28)
  face(wheel,navy,.719,.099,0,0,.119,28)
  for(let i=0;i<6;i++)box(wheel,aqua,.144,.727,.08,-Math.sin(i*pi/3)*.39,Math.cos(i*pi/3)*.39,.191).rotation.z=i*pi/3
  face(wheel,ink,.317,.15,0,0,.241)
  face(wheel,gold,.186,.202,0,0,.294,8)
  face(wheel,white,.08,.068,0,.541,.272)
  const operator=group(root,-5.73,.014,3.73)
  shadow(operator,2.1,1.65,0,0,.98)
  const inspect=buildForeman(operator,kit)
  return {
    views:{all:[0,2.4,0,-.335,.46,22.58,14.4],bellows:[0,2.78,.81,-.245,.23,10.48,6.33],pressure:[-6.47,3.05,-.4,-.17,.165,6.71,6.37],compressor:[6.5,2.05,-.28,-.61,.29,9.87,6.84]},
    animate(t){
      const f=t%18,phase=tau*f/18
      const pressure=.51+.351*Math.sin(phase*2-.45)+.072*Math.sin(phase*5)
      const bump=.5-.5*Math.cos(phase*6)
      const y=1.82+.39*bump,top=3.22+1.69*pressure+.096*bump
      axle.position.y=y
      feeds.scale.y=y-.15
      springs.scale.y=top-y-.56
      frame.position.y=top
      needle.rotation.z=angle(pressure)
      wheel.rotation.z=-phase*19-.35*Math.sin(phase*2)
      inspect(f)
    }
  }
}
