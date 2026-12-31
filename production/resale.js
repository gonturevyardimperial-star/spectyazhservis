// Final inspection and handover. The vehicle lift, bay lights and checklist
// demonstrate the sequence of work and are independent of real order status.
function buildResale(root,kit){
  const {T,group,mesh,box,cyl,beam,shadow,label,glow,ball,compact}=kit
  const iron='#26292d',graphite='#383c40',black='#17191c',alloy='#a6adb0',ash='#d6d5ca'
  const gold='#e6ac20',red='#a83c31',wood='#ae8358',blue='#4c6a79'
  const strip=glow('#fffbed'),active=glow('#98daa9'),pi=Math.PI
  kit.room(root)
  kit.shutter(root,4.79,5.83,4.62)
  function pipe(parent,colour,r,points){
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    mesh(parent,new T.TubeGeometry(path,points.length*3,r,6,false),colour,0,0,0)
  }
  // Oil-resistant markings around the inspection area and entrance.
  const bay=group(root,.18,0,.32)
  bay.rotation.y=.85
  for(const s of [-1,1]){
    box(bay,gold,7.92,.008,.072,0,.006,3.012*s)
    box(bay,gold,.072,.008,6.09,3.93*s,.006,0)
    for(const z of [-1.59,1.59])box(bay,ash,.68,.007,.049,3.32*s,.006,z)
    box(root,gold,.08,.008,3.24,4.79+3.06*s,.006,-4.185)
  }
  for(const z of [-1.04,1.04]){
    box(bay,iron,6.21,.012,.279,0,.009,z,.004)
    for(let i=0;i<38;i++)box(bay,black,.026,.008,.212,(i-18.5)*.157,.016,z)
  }
  // Two independent columns with a common lifting carriage. Arms pivot on
  // the carriage and reach reinforced sill points just inside the axles.
  const lift=moving(group(bay))
  const status=[]
  for(const s of [-1,1]){
    const x=1.06,z=2.39*s
    shadow(bay,1.78,1.58,x,z,.88)
    box(bay,black,1.02,.087,.838,x,.053,z,.017)
    for(const dx of [-.395,.395])for(const dz of [-.324,.324])
      cyl(bay,alloy,.038,.038,.044,x+dx,.114,z+dz,6)
    box(bay,iron,.489,4.74,.44,x,2.4,z,.026)
    box(bay,black,.361,4.61,.062,x,2.379,z-.219*s)
    for(const side of [-1,1]){
      box(bay,graphite,.057,4.63,.454,x+.223*side,2.384,z,.008)
      box(bay,alloy,.025,4.5,.024,x+.141*side,2.37,z-.256*s)
    }
    box(bay,black,.566,.11,.5,x,4.745,z,.016)
    box(bay,alloy,.24,.315,.026,x,3.55,z+.222*s)
    box(bay,red,.038,.131,.207,x-.25,3.598,z)
    box(bay,iron,.159,.569,.333,x-.305,1.624,z,.021)
    for(const [dy,c] of [[.147,red],[0,gold],[-.147,black]])
      cyl(bay,c,.044,.044,.051,x-.399,1.624+dy,z,12).rotation.z=pi/2
    const light=moving(box(bay,active,.029,.052,.171,x-.256,3.458,z))
    status.push(light)
    box(lift,graphite,.52,.78,.197,x,.51,z-.287*s,.024)
    box(lift,gold,.475,.234,.252,x,.208,z-.43*s,.019)
    for(const end of [-1,1]){
      const origin=[x+.166*end,.16,z-.501*s],pad=[1.11*end,.16,.991*s]
      const middle=origin.map((v,i)=>.28*v+.72*pad[i])
      beam(lift,gold,origin,middle,.204,.158,.016)
      beam(lift,'#c38b18',middle,pad,.16,.122,.01)
      cyl(lift,graphite,.109,.109,.153,pad[0],.217,pad[2])
      cyl(lift,black,.127,.127,.048,pad[0],.303,pad[2])
      cyl(lift,alloy,.065,.065,.27,origin[0],.167,origin[2],8)
    }
  }
  pipe(bay,black,.043,[[1.06,4.77,-2.39],[1.06,4.95,-2.28],[1.06,4.91,0],[1.06,4.95,2.28],[1.06,4.77,2.39]])
  shadow(bay,7.58,4.01,0,0,.99,.028)
  shadow(bay,6.1,3.19,0,0,.96,.031)
  const hero=moving(group(lift,0,.063,0))
  hero.userData.vehicle=true
  hero.scale.setScalar(1.42)
  buildCar(hero,kit)
  fleetPosition(lift,kit,'resale',hero,0,.063,0,Math.PI/2,1.19)
  // Workshop wall with lockable lower drawers and open tool boards.
  const bench=group(root,-3.22,0,-5.066)
  shadow(bench,10.06,2.25,0,.28,.99)
  box(bench,black,8.94,.188,.973,0,.119,0)
  for(let i=-2;i<=2;i++){
    const x=i*1.77
    box(bench,iron,1.765,1.048,.954,x,.669,0,.015)
    const n=i===0?2:5
    for(let k=0;k<n;k++){
      const y=.21+(k+.5)*.951/n
      box(bench,i===0?red:graphite,1.689,.949/n-.023,.041,x,y,.482,.007)
      box(bench,alloy,1.44,.029,.031,x,y+.951/n*.285,.518)
    }
  }
  box(bench,wood,8.97,.103,1.022,0,1.23,.019,.016)
  box(bench,iron,8.91,1.752,.139,0,2.149,-.409,.018)
  for(const x of [-3.355,-1.118,1.118,3.355]){
    box(bench,graphite,2.193,1.653,.061,x,2.139,-.308)
    box(bench,black,2.213,.788,.547,x,3.45,-.181,.023)
    for(const d of [-.538,.538]){
      box(bench,'#45494a',1.076,.742,.05,x+d,3.451,.111,.013)
      box(bench,alloy,.898,.035,.038,x+d,3.165,.143)
    }
    box(bench,strip,2.063,.046,.128,x,3.035,.037)
  }
  for(let k=0;k<11;k++){
    const x=-4.162+k*.247,h=.387+.04*k
    cyl(bench,alloy,.028,.038,h,x,2.67-h*.5,-.232,8)
    const ring=mesh(bench,new T.TorusGeometry(.064,.021,5,12),alloy,x,2.671,-.228)
    ring.rotation.z=.13
    for(const s of [-1,1])beam(bench,alloy,[x,2.68-h,-.234],[x+.062*s,2.59-h,-.234],.031)
  }
  box(bench,iron,2.56,.092,.218,.048,2.28,-.189)
  for(let k=0;k<12;k++){
    const x=-1.071+.205*k
    cyl(bench,k%3?red:gold,.053,.044,.269,x,2.449,-.146,8)
    cyl(bench,alloy,.012,.012,.399,x,2.061,-.146,6)
  }
  for(const x of [1.731,2.31,2.856,3.414,3.938]){
    box(bench,wood,.062,.77,.067,x,2.15,-.167).rotation.z=.15
    box(bench,alloy,.351,.145,.114,x-.062,2.546,-.167,.013)
  }
  for(const x of [-3.65,-3.43,-3.19,2.43,2.65,2.899]){
    cyl(bench,x<0?blue:ash,.091,.091,.32,x,1.444,.138)
    cyl(bench,red,.061,.071,.061,x,1.632,.138)
  }
  // A mobile diagnostic station with handover key, terminal and inspection lights.
  const stand=group(root,-5.34,0,2.138)
  stand.rotation.y=.25
  shadow(stand,3.91,2.28,0,0,.95)
  box(stand,black,2.685,.214,1.31,0,.202,0,.035)
  box(stand,iron,2.64,.971,1.27,0,.75,0,.027)
  box(stand,wood,2.781,.104,1.367,0,1.276,0,.023)
  box(stand,'#494c4b',2.509,.823,.029,0,.744,.637)
  label(stand,'ВЫДАЧА',1.37,.315,0,.762,.655,ash,'#494c4b')
  box(stand,black,.633,.041,.355,.546,1.353,-.266,.018)
  box(stand,iron,.126,.583,.119,.546,1.62,-.296)
  box(stand,black,1.307,.946,.103,.524,2.059,-.265,.032)
  const display='#192933'
  box(stand,display,1.235,.869,.018,.524,2.059,-.207)
  const ticks=['Осмотр','Подготовка','Выдача'].map((text,i)=>{
    const y=2.32-i*.261
    label(stand,text,.842,.183,.614,y,-.195,ash,display)
    cyl(stand,graphite,.057,.057,.017,.089,y,-.185,12).rotation.x=pi/2
    const tick=moving(cyl(stand,active,.048,.048,.018,.089,y,-.174,12))
    tick.rotation.x=pi/2;return tick
  })
  box(stand,graphite,1.024,.048,.356,.495,1.358,.237,.013)
  if(!compact)for(let k=0;k<4;k++)box(stand,black,.939,.018,.052,.495,1.387,.12+.073*k)
  const key=moving(group(stand,-.777,1.371,.078))
  box(stand,black,.851,.049,.743,-.772,1.354,.09,.024)
  mesh(key,new T.TorusGeometry(.113,.022,6,24),alloy,0,.664,0)
  box(key,black,.309,.467,.112,0,.334,0,.053)
  box(key,alloy,.128,.09,.084,0,.074,0,.015)
  for(let i=0;i<3;i++)box(key,i===0?red:graphite,.211,.099,.034,0,.211+.119*i,.062,.013)
  const inspect=buildForeman(group(root,-3.629,0,1.591),kit)
  shadow(root,1.27,1.29,-3.623,1.59,.89)
  // Mobile red drawer cabinet, hose coil and extinguishers by the rolling door.
  const trolley=group(root,5.719,0,.84)
  trolley.rotation.y=-.63
  shadow(trolley,3.86,2.15,0,0,.95)
  box(trolley,red,1.869,1.327,.963,0,.84,0,.037)
  box(trolley,black,1.959,.12,1.053,0,1.542,0,.027)
  for(let i=0;i<6;i++){
    box(trolley,'#872b24',1.69,.184,.053,0,.342+.198*i,.486,.008)
    box(trolley,alloy,1.54,.034,.048,0,.39+.198*i,.522)
  }
  for(const x of [-.735,.735])for(const z of [-.334,.334])
    cyl(trolley,black,.141,.141,.099,x,.141,z,12).rotation.x=pi/2
  for(const x of [-.51,-.14,.28])box(trolley,alloy,.094,.051,.453,x,1.626,.09,.018).rotation.y=-.33
  for(const x of [1.37,8.243]){
    cyl(root,red,.194,.193,.862,x,.478,-5.148)
    ball(root,red,.194,.129,.194,x,.902,-5.148)
    box(root,black,.27,.112,.127,x,1.059,-5.149,.028)
    box(root,ash,.226,.312,.032,x,.562,-4.974)
  }
  const reel=group(root,7.315,.443,-2.862)
  box(reel,iron,1.037,.103,.601,0,-.377,0,.018)
  for(let i=-2;i<=2;i++)mesh(reel,new T.TorusGeometry(.432,.055,6,24),black,0,.148,.096*i)
  pipe(root,black,.036,[[7.31,.371,-2.6],[7.67,.059,-2.31],[7.746,.05,-.46],[7.14,.05,1.013],[6.006,.257,.763]])
  return {
    views:{all:[0,2.674,0,.313,.381,22.58,13.96],podium:[.18,1.735,.32,-.143,.274,8.56,5.31],
      lot:[0,1.73,-.663,.344,.619,16.3,9.42],keys:[-5.01,1.379,2.124,-.185,.285,5.33,3.39]},
    animate(t){
      const f=t%18
      lift.position.y=1.547*(smooth((f+.12)/4.09)-smooth((f-8.16)/4.09))
      key.rotation.y=-.28+.47*Math.sin(t*pi/3)
      key.position.y=1.371+.184*smooth((f-11.64)/1.64)*(1-smooth((f-16.05)/1.82))
      ticks.forEach((g,i)=>{g.visible=f>=i*5.7+.3})
      for(const light of status)light.visible=f<4||f>8.16&&f<12.25
      inspect(t)
    }
  }
}
