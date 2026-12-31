// Vehicle presentation and handover. The lit signs illustrate the stages
// of one sale and have no relationship to any individual order.
function buildResale(root,kit){
  const {group,mesh,box,cyl,beam,shadow,label,glow,ball}=kit
  const mint='#0bbda2',sky='#308dc3',gold='#ffd03e',pea='#58bd70',navy='#183550'
  const led=glow('#a9fff1'),white=glow('#fcfdeb')
  box(root,navy,18.42,.66,12.42,0,-.418,0,.2)
  box(root,mint,18.38,.165,12.36,0,-.25,0,.064)
  box(root,'#bbd4df',18.35,.2,12.31,0,-.1,0,.09)
  for(let i=-8;i<=8;i+=2)box(root,'#92acbd',.023,.01,12,i,.002,0)
  for(let i=-5;i<=5;i+=2)box(root,'#92acbd',18,.01,.025,0,.002,i)
  // Glazed sales office with canopy and sliding double doors.
  box(root,'#39658a',17.94,4.59,1.81,0,2.25,-5.127,.18)
  for(let i=-5;i<=5;i++){
    const x=i*1.49
    box(root,i%2?'#499ac2':'#4388b2',1.45,3.54,.18,x,1.99,-4.186)
    for(const offset of [-.26,.08])
      box(root,'#82c8e3',.115,1.8,.038,x+offset,2.39,-4.074).rotation.z=-.42
    box(root,navy,1.45,.17,.1,x,1.47,-4.025)
    box(root,ice,.07,3.62,.18,x+.745,2,-4.088)
  }
  box(root,navy,18.2,.33,2.85,0,4.57,-4.66,.08)
  box(root,mint,18.18,.24,.14,0,4.62,-3.22,.04)
  for(const x of [-8.52,-2.36,2.36,8.52]){
    box(root,'#f6f7ed',.32,4.33,.68,x,2.18,-3.91,.068)
    box(root,mint,.36,1.1,.72,x,.55,-3.91,.06)
  }

  for(const x of [-6.2,-2.2,2.2,6.2])box(root,white,2.49,.136,.27,x,4.38,-3.51)
  box(root,navy,7.99,1.17,.43,0,4.48,-3.18,.14)
  label(root,'СТС  //  АВТО С ПРОБЕГОМ',7.72,.79,0,4.48,-2.95,gold,navy)
  box(root,navy,3.49,3.31,.33,0,1.65,-3.9,.05)
  for(const s of [-1,1]){
    box(root,sky,1.515,3.08,.22,s*.794,1.57,-3.68)
    box(root,mint,1.51,.19,.05,s*.794,1.42,-3.541)
    box(root,ice,.084,.85,.132,s*.175,1.59,-3.47,.029)
  }
  // Two cars ready for inspection in separate bays.
  for(const s of [-1,1]){
    const bay=group(root,s>0?5.03:-5.61,.014,-1.69)
    bay.rotation.y=s>0?.46:Math.PI-.46
    box(bay,'#739ab3',5.21,.037,2.79,0,.01,0,.034)
    for(const dir of [-1,1])box(bay,ice,5.08,.043,.074,0,.027,dir*1.31)
    shadow(bay,5.52,2.9,0,0,.89,.053)
    const car=group(bay,0,.05,0)
    buildCar(car,kit,s>0?'#1e8ff1':'#ffb819')
  }
  function planter(x,z){
    shadow(root,2.13,1.75,x,z,.69)
    cyl(root,navy,.49,.35,.87,x,.44,z,8)
    cyl(root,mint,.52,.52,.15,x,.85,z,8)
    cyl(root,'#996041',.099,.16,1.53,x,1.51,z,8)
    for(const [a,b,c,r] of [[0,2.44,0,.74],[-.36,2.04,.12,.43],[.37,2.12,-.06,.51],[0,2.81,.02,.43]])
      mesh(root,new T.IcosahedronGeometry(r,1),b>2.5?'#91d64b':b<2.35?'#0c987b':pea,x+a,b,z+c)
  }
  for(const s of [-1,1]){planter(s*8.15,.85);planter(s*2.85,-3.07)}
  // Rotating plinth and synchronised perimeter lights.
  const pad=group(root,.18,0,1.19)
  shadow(pad,8.03,7.87,0,0,.82)
  cyl(pad,navy,3.35,3.45,.35,0,.174,0,64)
  cyl(pad,mint,3.38,3.38,.109,0,.32,0,64)
  cyl(pad,ice,3.23,3.23,.131,0,.41,0,64)
  const turn=moving(group(pad))
  cyl(turn,'#536e88',2.92,2.98,.11,0,.528,0,64)
  const perimeter=[]
  for(let i=0;i<32;i++){
    const g=group(pad);g.rotation.y=i*Math.PI/16
    box(g,steel,.31,.033,.081,0,.489,3.096,.013)
    perimeter.push(moving(box(g,led,.32,.034,.09,0,.516,3.096)))
  }
  shadow(turn,6.6,3.17,0,0,.96,.602)
  const hero=group(turn,0,.59,0)
  hero.scale.setScalar(1.31)
  buildCar(hero,kit,'#f53150')
  // Handover stand with a rotating key and a small lock remote.
  const stand=group(root,-6.49,0,2.41)
  shadow(stand,3.44,2.88,0,0,.82)
  cyl(stand,navy,1.09,1.18,.19,0,.12,0,32)
  cyl(stand,mint,1,1,.89,0,.64,0,32)
  cyl(stand,navy,1.09,1.09,.22,0,1.15,0,32)
  cyl(stand,led,.94,.94,.038,0,1.281,0,32)
  box(stand,navy,1.95,.58,.14,0,.695,.97,.061)
  label(stand,'ВЫДАЧА',1.79,.44,0,.695,1.052,ice,navy)
  const key=moving(group(stand,0,1.405,0))
  const ring=mesh(key,new T.TorusGeometry(.564,.165,10,36),gold,0,2.178,0)
  ring.rotation.z=.42
  box(key,gold,.324,1.69,.258,0,.879,0,.052)
  box(key,orange,.079,1.13,.027,-.054,.973,.128,.01)
  for(const y of [.23,.671])box(key,gold,.45,.211,.242,.212,y,0,.037)
  const remote=group(key,.67,1.7,-.02)
  remote.rotation.z=.49
  box(remote,navy,.56,.985,.26,0,-.21,0,.12)
  for(const y of [-.34,-.07])box(remote,y<-.2?teal:ice,.319,.17,.08,0,y,.119,.047)
  const tick=buildForeman(group(root,-4.235,0,3.58),kit)
  shadow(root,1.36,1.47,-4.22,3.55)
  // Inspection, preparation, handover. The three checks light in sequence.
  const board=group(root,6.62,0,2.19)
  board.rotation.y=-.28
  shadow(board,5.67,2.78,0,0)
  for(const x of [-1.34,1.34]){
    box(board,steel,.27,1.23,.28,x,.648,0,.052)
    box(board,navy,.59,.19,1.54,x,.094,0,.057)
  }
  box(board,navy,4.22,3.24,.47,0,2.37,0,.18)
  box(board,gold,3.94,.76,.14,0,3.455,.245,.093)
  label(board,'ПРОДАЖА',3.13,.603,0,3.45,.328,navy,gold)
  const ticks=['Осмотр','Подготовка','Выдача'].map((text,i)=>{
    const y=2.586-i*.645
    label(board,text,2.41,.481,-.501,y,.251,'#f6f7ed',navy)
    const base=group(board,1.337,y,.278)
    cyl(base,'#47708b',.246,.246,.09,0,0,0,20).rotation.x=Math.PI/2
    const check=moving(group(base))
    cyl(check,mint,.246,.246,.106,0,0,0,20).rotation.x=Math.PI/2
    beam(check,white,[-.144,0,.067],[-.04,-.102,.067],.063)
    beam(check,white,[-.055,-.104,.067],[.147,.105,.067],.067)
    return check
  })
  for(const s of [-1,1]){
    for(let i=0;i<3;i++){
      const tag=group(root,s*(1.59+i*.99),.02,4.97)
      cyl(tag,steel,.18,.22,.11,0,.05,0)
      cyl(tag,silver,.045,.045,.73,0,.45,0)
      ball(tag,yellow,.12,.12,.12,0,.87,0)
      if(i<2)for(const d of [0,1])beam(tag,'#ec3b50',[s*d*.5,.8-d*.175,0],[s*(d+1)*.5,.625+d*.175,0],.064)
    }
  }
  return {
    views:{all:[0,1.91,0,-.26,.46,22.58,13.43],podium:[.18,1.47,1.07,-.19,.29,9.58,5.58],
      lot:[0,2.05,-2.19,-.12,.47,19.5,7.58],keys:[-5.64,1.82,2.55,-.33,.21,7.5,5.28]},
    animate(t){
      const f=t%18
      turn.rotation.y=1.03-f*Math.PI/9
      key.rotation.y=-.28+.47*Math.sin(t*Math.PI/3)
      key.position.y=1.5+.143*Math.cos(t*Math.PI/3)
      ticks.forEach((g,i)=>{g.visible=f>=i*5.7+.3})
      perimeter.forEach((g,i)=>{g.visible=(i+f*32/9)%8<4.2})
      tick(t)
    }
  }
}
