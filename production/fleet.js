// The only inputs from a vehicle record are anonymous silhouette codes.
// Cabin points along -Z. The four weld fixtures share the same mounting rails.
function buildFleetChassis(node,kit,loaded=false){
  node.userData.vehicle=true
  const variants=new Map()
  node.userData.setModel=value=>{
    const kind=Number.isInteger(value)&&value>=1&&value<=6?value:0
    if(!variants.has(kind)){
      const key=kind+(loaded?10:0)
      if(!kit.vehicles.has(key)){
        const frame=new T.Group()
        assembleChassis(frame,kit,kind,loaded)
        if(kit.webgl)batch(frame)
        kit.vehicles.set(key,frame)
      }
      const model=moving(kit.vehicles.get(key).clone())
      variants.set(kind,model)
      node.add(model)
      kit.changed=true
    }
    for(const [code,model] of variants)model.visible=kind===code
  }
}

function assembleChassis(root,kit,kind,loaded){
  const {group,box,cyl,mesh,shadow,compact}=kit
  const heavy=[3,5,6].includes(kind),radius=heavy?.394:.343
  const rubber='#201f1e',steel='#454644',black='#242628',rim='#bdbcb8',silver='#9c9993'
  const part=(...a)=>box(root,...a)
  shadow(root,3.37,6.17,0,.01,.95,.016)
  shadow(root,2.52,3.26,0,-1.59,.88,.018)
  for(const s of [-1,1]){
    // Open-section rails with flanges, cross members and mounting holes.
    part(steel,.094,.155,4.604,s*.485,.655,.173)
    for(const y of [.579,.73])part('#62625e',.122,.023,4.635,s*.478,y,.165)
    if(!compact)for(let j=0;j<13;j++)cyl(root,black,.023,.023,.013,s*.534,.657,-.52+j*.239,8).rotation.z=Math.PI/2
    part(black,.101,.105,1.128,s*.528,.471,1.489)
    part('#565755',.154,.284,.405,s*.51,.478,1.576)
    part(black,.145,.388,.058,s*.744,.315,2.02)
    part('#7a2220',.295,.134,.085,s*.693,.605,2.53)
    part('#ec8b28',.076,.097,.083,s*.798,.608,2.542)
    part(silver,.236,.041,.086,s*.687,.556,2.531)
    if(loaded)part('#41494d',.127,.131,3.112,s*.722,.927,.93)
  }
  part(black,1.835,.148,.154,0,.556,2.424)
  part(rim,.473,.112,.032,0,.562,2.512)
  for(let i=0;i<5;i++){
    const z=-.45+i*.678
    part(steel,.97,.123,.093,0,.648,z)
    if(loaded)part(silver,1.37,.1,.132,0,.939,z)
  }
  if(loaded){
    for(const z of [-.568,2.423])part('#ba8a30',1.576,.126,.068,0,.947,z)
    for(const s of [-1,1])part(steel,.087,.11,3.083,s*.534,.812,.931)
  }
  cyl(root,steel,.062,.062,2.675,0,.445,.357,12).rotation.x=Math.PI/2
  cyl(root,black,.171,.171,.424,0,.393,1.574,12).rotation.z=Math.PI/2
  part(heavy?silver:'#555757',.346,.41,1.037,.703,.45,.149,.063)
  for(const z of [-.205,.5])part(black,.355,.428,.059,.702,.45,z,.036)
  part('#494a48',.367,.357,.686,-.712,.45,.044,.043)
  const thickness=heavy?.32:.279
  const tire=wheelProfile(radius,thickness,compact)
  for(const z of [-1.73,1.576]){
    cyl(root,steel,.079,.079,1.59,0,radius,z,12).rotation.z=Math.PI/2
    for(const s of [-1,1]){
      const axle=group(root,s*.783,radius,z)
      axle.rotation.y=s>0?Math.PI/2:-Math.PI/2
      mesh(axle,tire,rubber,0,0,0)
      if(heavy&&z>0)mesh(axle,tire,rubber,0,0,-thickness*.953)
      const hub=(c,r,h,d)=>{cyl(axle,c,r,r,h,0,0,d,compact?18:32).rotation.x=Math.PI/2}
      const outside=thickness*.5
      hub(steel,radius*.627,.179,.046)
      hub(rim,radius*.589,.034,outside-.026)
      hub('#5c5b59',radius*.484,.017,outside-.012)
      hub(silver,radius*.42,.026,outside-.007)
      hub(steel,radius*.211,.073,outside+.014)
      if(!compact){
        for(let j=0;j<(heavy?10:6);j++){
          const a=j*2*Math.PI/(heavy?10:6)
          for(const [r,size,c] of [[.392,.026,black],[.256,.014,rim]]){
            cyl(axle,c,size,size,.022,r*radius*Math.sin(a),r*radius*Math.cos(a),outside+.007,8).rotation.x=Math.PI/2
          }
        }
        mesh(axle,new T.TorusGeometry(radius*.719,.004,4,36),'#2f2c2a',0,0,thickness*.505)
      }
      shadow(root,thickness*2.9,radius*2.84,.77*s,z,.89,.021)
    }
  }
  if(heavy)heavyCab(root,kit,kind)
  else lightCab(root,kit,kind)
}

function wheelProfile(r,w,compact){
  const points=[[.56,-.39],[.635,-.49],[.89,-.5],[.98,-.356],[1,-.28]]
  if(!compact)for(const z of [-.195,0,.195])points.push([1,z-.022],[.981,z-.013],[.981,z+.013],[1,z+.022])
  points.push([1,.282],[.98,.356],[.89,.5],[.635,.49],[.56,.39],[.56,-.39])
  const geo=new T.LatheGeometry(points.map(([x,y])=>new T.Vector2(x*r,y*w)),compact?16:36)
  return geo.rotateX(Math.PI/2)
}

// A hall displays the assigned vehicle named on its marker. Demonstration
// machinery remains independent from the order, even while the lift is moving.
function fleetPosition(parent,kit,station,example,x,y,z,yaw,scale,loaded=false){
  const car=moving(kit.group(parent,x,y,z))
  if(example)moving(example)
  car.rotation.y=yaw
  car.scale.setScalar(scale)
  car.userData.spot=station
  buildFleetChassis(car,kit,loaded)
  kit.positions.set(station,code=>{
    car.visible=code!=null
    if(example)example.visible=!car.visible
    if(car.visible)car.userData.setModel(code)
  })
  car.visible=false
  return car
}

function buildFleetGallery(root,kit){
  kit.room(root)
  const {group,box,label,cyl,shadow}=kit
  const names=['Ford Transit','ГАЗель NEXT','MAN TGX']
  const indicators=[]
  for(let i=0;i<3;i++){
    const x=(i-1)*5.57
    kit.shutter(root,x,4.85,4.14)
    const car=group(root,x,.021,.18)
    const scale=i===2?1.52:1.415
    car.rotation.y=Math.PI-.37
    car.scale.setScalar(scale)
    assembleChassis(car,kit,i+1,false)
    const sign=group(root,x,4.966,-5.64)
    box(sign,dark,4.72,.726,.147,0,0,0,.024)
    label(sign,names[i],4.41,.532,0,0,.078,ice,dark)
    const lamp=moving(group(sign,0,-.394,.074))
    box(lamp,kit.glow('#ffce67'),4.62,.06,.053,0,0,0)
    indicators.push(lamp)
    for(const side of [-1,1]){
      const dx=x+side*2.677
      box(root,yellow,.093,.017,10.451,dx,.011,.217)
      box(root,yellow,1.853,.017,.087,dx-side*.899,.011,5.429)
      const barrier=group(root,x+side*2.379,0,-5.064)
      shadow(barrier,1.16,1.17,0,0)
      cyl(barrier,dark,.179,.183,.142,0,.076,0)
      cyl(barrier,yellow,.095,.102,1.128,0,.576,0)
      for(const y of [.537,.82])cyl(barrier,dark,.104,.104,.121,0,y,0)
    }
  }
  return {
    views:{all:[0,2.766,0,.223,.367,22.17,13.191],
      ford:[-5.57,1.32,.37,-.014,.236,8.52,5.41],
      gaz:[0,1.36,.37,-.118,.261,8.62,5.68],
      man:[5.57,1.944,.3,.078,.31,9.28,6.74]},
    animate(t){indicators.forEach((lamp,i)=>{lamp.scale.x=.64+.359*Math.cos(t*1.72-i*.95)})}
  }
}
