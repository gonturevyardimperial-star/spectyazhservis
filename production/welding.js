// Four welding fixtures and two rows of parking spaces. Only anonymous occupancy
// codes and a bounded queue length enter the model.
function buildWelding(root,kit,{campus=false}={}){
  const {T,box,cyl,mesh,group,beam,label,glow,shadow}=kit
  const ink='#212327',panel='#404246',rail='#62676a',metal='#a4a7a5',white='#ece9dd'
  const gold='#e6ac2a',coral='#a63322',marine='#38617c',aqua='#437465'
  const light=glow('#f5fff3'),arc=glow('#d0ffff'),fire=glow('#ffb324')
  const anchors={},bays=[]
  kit.room(root)
  const pavement=kit.asphalt()
  const views={
    all:[0,2.6,2.875,.112,.622,21.5,17.55],
    posts:[0,1.82,-2.62,-.065,.51,18.96,9.25],
    queue:[0,1.06,6.43,-.068,.667,19.22,10.3],
    top:[0,.95,2.875,0,1.45,19.5,19.6]
  }

  let parking
  if(campus){
    // The campus has one shared parking lot. This apron leads only to the bays.
    for(let i=0;i<4;i++){
      const lane=group(root,(i-1.5)*4.38,.025,3.51)
      lane.userData.spot='weld'+(i+1)
      box(lane,pavement,4.246,.023,4.981,0,0,0)
      for(const side of [-1,1]){
        box(lane,gold,.058,.026,4.683,side*2.087,.021,0)
        box(lane,gold,.935,.029,.209,side*.267,.021,-.745).rotation.y=-side*.793
      }
      box(lane,gold,.206,.03,1.683,0,.021,-.008)
      box(lane,ice,2.008,.03,.107,0,.021,1.758)
    }
  }else{
    const extension=parkingPitch(false),apronZ=3.534+extension/2
    box(root,'#373739',18.36,.31,extension,0,-.191,6.165+extension/2)
    box(root,pavement,18.36,.053,extension,0,-.0265,6.165+extension/2)
    const apron=group(root,0,0,apronZ)
    parking=buildChassisParking(apron,kit,false)
    for(const [id,[x,y,z]] of Object.entries(parking.anchors))anchors[id]=[x,y,z+apronZ]
  }

  // Shutter leaves, pegboards and lift columns are part of the drop target.
  // Leave the brickwork exposed above the equipment.
  function backWall(index,x){
    const wall=group(root,x,0,0)
    wall.userData.spot='weld'+(index+1)
    const plate=(...a)=>box(wall,...a)
    if(index===1||index===2){
      kit.shutter(wall,0,3.55,3.72)
    }else{
      // Fixed wall cabinet with sliding bins and hanging spanners.
      plate(panel,3.31,1.31,.282,0,.657,-5.665)
      plate(metal,3.397,.092,.377,0,1.348,-5.625)
      for(const side of [-1,1]){
        for(let i=0;i<3;i++){
          plate(i===2?coral:rail,1.562,.339,.062,.812*side,.311+i*.36,-5.512)
          plate(metal,1.429,.043,.039,.812*side,.442+i*.36,-5.473)
        }
      }
      plate(rail,3.217,1.541,.099,0,2.236,-5.78)
      plate(ink,3.054,1.406,.066,0,2.235,-5.722)
      for(let j=0;j<7;j++){
        const xx=-1.342+j*.208,h=.381+j*.092
        plate(metal,.056,h,.04,xx,2.761-h/2,-5.655)
        cyl(wall,metal,.081,.081,.05,xx,2.758-h,-5.65,7).rotation.x=Math.PI/2
        cyl(wall,ink,.037,.037,.064,xx,2.758-h,-5.647,7).rotation.x=Math.PI/2
      }
      for(let j=0;j<4;j++){
        const xx=.242+j*.194
        plate(metal,.025,.413,.041,xx,2.33,-5.646)
        plate(j%2?gold:coral,.104,.34,.098,xx,2.683,-5.644)
      }
      plate(metal,1.14,.074,.204,.781,1.752,-5.579)
      for(let j=0;j<3;j++)plate(coral,.312,.221,.208,.434+j*.343,1.882,-5.601)
      // Coiled air line and the hook above it.
      plate(ink,.133,.067,.265,1.119,2.833,-5.581)
      for(let j=0;j<2;j++)mesh(wall,airLine,ink,1.119,2.514,-5.534+j*.063)
      plate(ink,.047,.652,.047,1.414,2.227,-5.492)
    }
    const y=4.48
    plate(ink,2.305,.684,.085,0,y,-5.693)
    plate(gold,.076,.675,.03,-1.088,y,-5.64)
    label(wall,'ПОСТ 0'+(index+1),1.983,.53,.033,y,-5.635,white,ink)
    plate(rail,2.822,.122,.38,0,5.172,-5.632)
    plate(light,2.699,.063,.17,0,5.108,-5.491)
  }
  const airLine=new T.TorusGeometry(.298,.038,5,16)
  function lift(g,side){
    const x=.155+side*1.331,z=-1.343
    const base=group(g,x,0,z)
    const post=(...a)=>box(base,...a)
    shadow(base,1.332,1.287,0,0,.87,.043)
    post(ink,.511,.088,.582,0,.072,0,.023)
    post('#232427',.288,3.218,.351,0,1.658,0,.032)
    post(rail,.065,3.042,.305,-side*.124,1.629,.032)
    post(ink,.331,.089,.408,0,3.243,0)
    post(metal,.041,2.51,.045,side*.074,1.768,.174)
    post(ink,.414,.591,.466,-side*.044,.482,0)
    post(gold,.319,.103,.461,-side*.044,.732,.014)
    post(white,.152,.28,.018,0,2.316,.177)
    post(gold,.151,.068,.023,0,2.401,.181)
    for(const k of [-1,1]){
      const head=[-side*.84,.301,k*.661]
      beam(base,gold,[-side*.105,.301,k*.153],head,.147,.147,.016)
      cyl(base,ink,.115,.115,.166,head[0],.449,head[2],10)
      post(metal,.056,.031,.056,.192*side,.129,.222*k)
    }
    if(side>0){
      post(rail,.226,.459,.157,.021,1.421,.222,.02)
      for(const i of [-1,1])cyl(base,i<0?coral:aqua,.046,.046,.031,.016,1.432+i*.079,.311,8).rotation.x=Math.PI/2
      post(ink,.08,.781,.081,.211,1.157,.068)
    }
  }

  // A pair of independently pulsed fans of tapered sparks, each in one mesh.
  function sparks(count){
    const positions=[]
    for(let i=0;i<count;i++){
      const a=i*2.39996,dy=.26+.57*(i%4)/3
      const x=Math.cos(a),z=Math.sin(a),l=.335+.326*(i%3)/2
      const tip=[x*l,dy*l,z*l],base=new T.Vector3(x,dy,z).multiplyScalar(l*.501)
      for(let j=0;j<3;j++){
        const end=m=>[base.x-z*Math.cos(m)*.029,base.y+Math.sin(m)*.029,base.z+x*Math.cos(m)*.029]
        positions.push(...end(j*2.0944),...end((j+1)*2.0944),...tip)
      }
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.computeVertexNormals()
    return geo
  }
  const sparkGeometry=sparks(13)
  function bay(index){
    const x=(index-1.5)*4.38
    anchors['weld'+(index+1)]=[x,2.6,-3.31]
    const g=group(root,x,0,-2.55)
    g.userData.spot='weld'+(index+1)
    const p=(...a)=>box(g,...a)
    p(pavement,4.267,.014,5.84,0,.007,-.078)
    backWall(index,x)
    for(const s of [-1,1]){
      p(gold,.065,.016,5.739,s*2.045,.022,-.079)
      p(rail,.136,.053,5.424,.156+s*.791,.037,-.047)
      p(gold,.872,.021,.089,s*1.644,.033,2.741)
      p(metal,.365,.096,.264,.156+s*.793,.062,-2.304)
      lift(g,s)
    }
    shadow(g,1.17,2.066,1.574,.184,.91,.029)
    // Bench, gas cylinders and welding carriage guide.
    p(ink,.509,1.054,1.061,1.613,.562,.058)
    p(coral,.555,.102,1.135,1.613,1.113,.058)
    for(let j=0;j<3;j++){
      p(coral,.446,.173,.089,1.614,.394+j*.236,.605)
      p(metal,.163,.052,.054,1.614,.394+j*.236,.664)
    }
    for(let k=0;k<2;k++){
      const z=-1.995-k*.429
      cyl(g,k?marine:aqua,.18,.18,1.19,1.621,.632,z,10)
      cyl(g,metal,.052,.18,.157,1.621,1.304,z,10)
      cyl(g,ink,.05,.05,.129,1.621,1.435,z,8)
      cyl(g,gold,.188,.188,.087,1.621,1.068,z,10)
    }
    p(ink,.557,.131,3.504,-1.528,.116,.789)
    for(const s of [-1,1])p(metal,.082,.063,3.454,-1.528+s*.154,.19,.789)
    const car=moving(group(g,.155,.066,-.025))
    car.userData.spot=g.userData.spot
    buildFleetChassis(car,kit,true)
    const rig=moving(group(g,-1.528,.217,.59))
    box(rig,ink,.603,.16,.623,0,.086,0)
    cyl(rig,gold,.243,.279,.298,0,.303,0,12)
    // The robot traverses the left beam of the subframe on a linear guide.
    const tip=[.964,.871,0]
    const shoulder=[0,.482,0],elbow=[-.105,1.613,0],wrist=[.686,1.371,0]
    beam(rig,gold,shoulder,elbow,.258,.254,.025)
    beam(rig,gold,elbow,wrist,.196,.221,.028)
    beam(rig,ink,[-.16,.551,.137],[-.268,1.546,.137],.069)
    beam(rig,metal,[-.066,1.787,0],[.648,1.551,0],.058)
    for(const [u,v] of [shoulder,elbow,wrist]){
      cyl(rig,ink,.173,.173,.299,u,v,0,12).rotation.x=Math.PI/2
      cyl(rig,gold,.103,.103,.323,u,v,0,10).rotation.x=Math.PI/2
    }
    beam(rig,ink,wrist,[.861,1.061,0],.13)
    beam(rig,metal,[.861,1.061,0],tip,.073)
    const flame=moving(group(rig,...tip))
    const flash=moving(mesh(flame,new T.OctahedronGeometry(.166),arc,0,0,0))
    const rays=[fire,arc].map(color=>moving(mesh(flame,sparkGeometry,color,0,0,0)))
    flash.castShadow=false
    for(const ray of rays)ray.castShadow=false
    const station={
      car,flame,
      animate(t){
        if(!flame.visible){rig.position.z=.59;return}
        const phase=t*Math.PI/9+index*1.53
        rig.position.z=.918+1.251*Math.sin(phase*3)
        flash.scale.setScalar(.783+.254*Math.cos(phase*117))
        for(let i=0;i<2;i++){
          const ray=rays[i],f=((phase*36/Math.PI)+i*.5)%1
          ray.rotation.y=phase*5+i*1.878
          ray.scale.setScalar(.261+f*(i ? .655 : 1.073))
          ray.position.y=-.131*f*f
        }
      }
    }
    return station
  }
  for(let i=0;i<4;i++)bays.push(bay(i))
  function setOccupancy(posts=[],waiting=0,vehicles=[]){
    bays.forEach(({car,flame},i)=>{
      const status=posts?.[i]
      car.visible=status===1||status===2
      if(car.visible)car.userData.setModel(vehicles[i])
      flame.visible=status===2
    })
    parking?.setWaiting(waiting,vehicles)
  }
  setOccupancy()
  return {views,anchors,setOccupancy,animate(t){for(const station of bays)station.animate(t)}}
}

// The local apron and the campus share the same twelve logical spaces. Keep
// each truck separate from its floor so a parked truck can be picked alone.
function buildChassisParking(lot,kit,large){
  const {group,box,label,cyl}=kit
  const ink='#202327',asphalt=kit.asphalt(),gold='#e5b232',white='#eeeee9'
  const cars=[]
  const step=large?6.75:2.914,depth=large?11.8:5.076,size=large?1.943:.794
  const pitch=parkingPitch(large),totalDepth=depth+pitch,w=step*parkingColumns
  const anchors={queue:[0,large?4.26:2.46,-totalDepth*.348]}
  const b=(...args)=>box(lot,...args)
  lot.userData.spot='queue'
  b(asphalt,w+.49,.025,totalDepth,0,.004,0)
  for(const side of [-1,1]){
    b(gold,w+.473,.052,.076*size,0,.029,side*(totalDepth/2-.07*size))
    b(gold,.091*size,.034,totalDepth,side*(w/2+.116*size),.029,0)
    b(gold,w,.02,.057*size,0,.032,side*(pitch-depth)/2)
  }
  for(let i=-6;i<=6;i++)b(white,step*.28,.016,.06*size,i*step*.45,.035,0)
  for(let i=0;i<parkingCapacity;i++){
    const col=i%parkingColumns,row=Math.floor(i/parkingColumns)
    const slot=group(lot,(col-(parkingColumns-1)/2)*step,0,(row-.5)*pitch)
    const id='park'+i
    slot.userData.spot=id
    anchors[id]=[slot.position.x,2.246*size,slot.position.z+1.134*size]
    const line=(...a)=>box(slot,...a)
    line(asphalt,step-.048,.014,depth-.34*size,0,.023,0)
    for(const side of [-1,1]){
      const x=side*(step/2-.072*size)
      line(gold,.057*size,.016,depth-.54*size,x,.038,0)
      line(gold,.173*size,.028,.752*size,x,.052,depth/2-.633*size)
      line(gold,.661*size,.028,.141*size,x-side*.25*size,.052,depth/2-.329*size)
      line(gold,.516*size,.138*size,.15*size,.526*size*side,.074*size+.029,-depth/2+.456*size)
    }
    line(ink,1.931*size,.133*size,.145*size,0,.068*size+.029,-depth/2+.456*size)
    const mark=moving(group(slot,0,.049,0))
    const number=label(mark,String(i+1),1.029*size,1.272*size,0,.016,0,white,'transparent')
    number.rotation.x=-Math.PI/2
    const node=moving(group(slot,0,.032,0))
    node.userData.spot=id
    node.rotation.y=Math.PI
    node.scale.setScalar(size)
    buildFleetChassis(node,kit)
    cars.push({node,mark})
  }
  if(!large){
    // The raised parking sign sits between the robot lanes and the queue.
    for(const x of [-1.6,1.6])cyl(lot,ink,.037,.048,1.183,x,.602,-2.435-pitch/2,8)
    b(ink,4.144,.739,.152,0,1.227,-2.441-pitch/2,.061)
    label(lot,'P',.536,.548,-1.612,1.227,-2.354-pitch/2,white,'#29567a')
    label(lot,'СТОЯНКА',2.927,.516,.366,1.227,-2.354-pitch/2,gold,ink)
  }
  function setWaiting(waiting,vehicles=[]){
    const count=Number.isInteger(waiting)?clamp(waiting,0,parkingCapacity):0
    cars.forEach(({node,mark},i)=>{
      node.visible=i<count;mark.visible=!node.visible
      if(node.visible)node.userData.setModel(vehicles[4+i])
    })
  }
  setWaiting(0)
  return {anchors,setWaiting}
}
