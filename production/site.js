// A single cutaway campus. All six work areas use their own mechanisms on a
// common clock. Only the overview uses the lower-detail kit.
function buildSite(root,kit){
  const {group,box,shadow,label,cyl,mesh,glow}=kit
  const scale=.3
  const site=group(root,0,0,-2.46*scale)
  site.scale.setScalar(scale)
  const sections=[
    ['paint',-19.7,-10.65],['welding',0,-10.65],['pneuma',19.7,-10.65],
    ['resale',-19.7,11.44],['towing',0,11.44],['electrics',19.7,11.44]
  ]
  const activities=[],anchors={}
  let welding
  for(const [id,x,z] of sections){
    const hall=group(site,x,.045,z)
    hall.userData.station=id
    const model=workcells[id](hall,kit)
    if(id==='welding')welding=model
    activities.push(model.animate)
    anchors[id]=[x*scale,3.98*scale,(z-2.46)*scale]
  }
  const road='#536e87',lawn='#55ba95',grass='#6ad18d',stone='#92b1bf',paint='#fff3c8'
  const bright=glow('#f8ffff')
  // Recessed common slab. The floors sit flush with the apron.
  box(site,dark,68.85,1.22,42.92,0,-.96,2.62,.39)
  box(site,teal,68.68,.37,42.77,0,-.49,2.62,.24)
  box(site,stone,68.59,.34,42.69,0,-.217,2.62,.16)
  box(site,lawn,68.16,.057,42.21,0,-.064,2.62)
  box(site,road,67.63,.042,26.8,0,-.029,9.96)
  box(site,stone,59.15,.049,14.48,0,-.015,11.17)
  box(site,stone,58.8,.07,13.97,0,-.058,-10.56)
  // Follow a rounded rectangle by arc length. Two straight sections and two
  // quarter turns per half-lap, with no speed discontinuity at the corners.
  const a=31.64,midZ=9.96,b=11.15,r=3.98
  const long=2*(a-r),short=2*(b-r),bend=Math.PI*r/2
  const half=long+short+2*bend
  function pose(distance){
    const offset=distance%(2*half),sign=offset<half?1:-1
    let d=offset%half,x,z,angle
    if(d<long){x=a-r-d;z=-b;angle=0}
    else if(d<long+bend){
      angle=(d-long)/r
      x=-a+r-r*Math.sin(angle);z=-b+r-r*Math.cos(angle)
    }else if(d<long+bend+short){x=-a;z=-b+r+d-long-bend;angle=Math.PI/2}
    else{
      angle=Math.PI/2+(d-long-bend-short)/r
      x=-a+r-r*Math.sin(angle);z=b-r-r*Math.cos(angle)
    }
    return [x*sign,midZ+z*sign,angle+(sign<0?Math.PI:0)]
  }
  // The perimeter lane, zebra crossings and dashed centre markings.
  for(const z of [-3.34,.99,18.64,23.23])box(site,paint,54,.026,.13,0,.012,z)
  for(const x of [-33.62,33.62])box(site,paint,.125,.02,15.4,x,.013,midZ)
  for(let i=0;i<60;i++){
    const [x,z,heading]=pose(2*half*i/60)
    if(Math.abs(Math.abs(x)-9.86)<1.76)continue
    box(site,'#ccdfe8',1.22,.017,.106,x,.007,z).rotation.y=heading
  }
  for(const x of [-9.86,9.86])for(const z of [-1.19,21.11]){
    for(let i=-3;i<=3;i++)box(site,ice,2.21,.022,.26,x,.022,z+i*.49)
  }
  for(const side of [-1,1]){
    for(const x of [-23.8,-3.2,17.1])for(const s of [-1,1]){
      const marker=group(site,x*side,.026,midZ-b*side)
      marker.rotation.y=side<0?Math.PI:0
      box(marker,paint,.74,.03,.184,0,0,.203*s).rotation.y=-s*.628
      box(marker,paint,.74,.03,.184,.692,0,.203*s).rotation.y=-s*.628
    }
    for(const x of [-19.7,0,19.7]){
      const z=side<0?-3.89:17.965
      for(let j=0;j<20;j++)box(site,j%2?yellow:dark,.88,.166,.22,x+(j-9.5)*.88,.059,z)
    }
    // Green strips with street lights separating the individual bays.
    for(const z of [-10.65,11.44]){
      const x=side*9.85
      box(site,ice,1.18,.24,12.39,x,.043,z)
      box(site,grass,1.02,.16,12.17,x,.176,z)
      for(const dz of [-4.25,4.23]){
        box(site,steel,.48,.6,.48,x,.45,z+dz)
        cyl(site,steel,.079,.114,3.8,x,2.16,z+dz,7)
        box(site,dark,.24,.21,1.28,x,4.08,z+dz+.51)
        box(site,bright,.34,.134,1.02,x,3.957,z+dz+.66)
      }
    }
  }
  function tree(x,z,size){
    const base=group(site,x,0,z)
    base.scale.setScalar(size)
    shadow(base,3.63,2.94,0,0,.72,.041)
    cyl(base,'#a46741',.139,.229,1.84,0,.87,0,6)
    mesh(base,new T.IcosahedronGeometry(1.09,0),'#148667',0,1.82,0)
    mesh(base,new T.IcosahedronGeometry(.939,0),'#4bbc64',.174,2.43,.04)
    mesh(base,new T.IcosahedronGeometry(.68,0),'#a6d94d',.25,2.96,0)
  }
  for(const s of [-1,1]){
    for(let i=0;i<4;i++)tree((30.14+i%2*2.39)*s,-5.61-i*3.47,1.05+i*.148)
    for(const x of [-9.85,9.85])tree(x,s<0?-10.99:12.81,.68)
    box(site,steel,.29,.88,14.12,33.88*s,.345,-10.92)
    box(site,yellow,.29,.13,14.16,33.88*s,.881,-10.92)
    for(let i=0;i<7;i++)box(site,steel,.24,1.43,.24,33.88*s,.66,-17.65+i*2.21)
  }
  // One continuous overhead utility run and the STS entrance sign.
  for(const x of [-29.05,-9.86,9.86,29.05]){
    box(site,steel,.46,6.15,.52,x,3.05,-16.53)
    box(site,yellow,.58,1.38,.67,x,.69,-16.53)
  }
  box(site,steel,58.75,.34,.71,0,6.045,-16.53)
  box(site,teal,58.51,.165,.72,0,6.284,-16.53)
  for(const x of [-6.25,6.25])box(site,steel,.35,1.86,.46,x,6.91,-16.53)
  box(site,dark,15.91,2.29,.53,0,7.53,-16.5,.15)
  label(site,'СТС  //  СПЕЦТЯЖСЕРВИС',15.49,1.61,0,7.52,-16.207,yellow,dark)
  for(const x of [-7.8,7.8])box(site,yellow,.205,1.95,.061,x,7.51,-16.23)
  for(const x of [-28,-17,-6,5,16,27]){
    for(let j=0;j<4;j++)box(site,yellow,.52,.73,.11,x+j*.845,-.96,24.09).rotation.z=-.42
  }
  const van=moving(group(site))
  const roll=buildTransit(van,kit)
  shadow(van,6.8,3.15,0,0,.99,.049)
  const raycaster=new T.Raycaster()
  return {
    anchors,
    setOccupancy(posts,waiting){welding.setOccupancy(posts,waiting)},
    views:{
      all:[0,.59,0,-.145,.735,23.36,12.6],
      top:[0,.52,0,0,1.37,21.73,13.7],
      shop:[0,.79,-3.59,-.094,.53,19.03,5.6],
      yard:[0,.73,2.3,.102,.63,19.03,5.6]
    },
    pick(camera,coords){
      raycaster.setFromCamera(coords,camera)
      // Test visible surfaces on tap only. A nearer vehicle or wall can hide
      // another bay at a low angle. Ignore translucent shadow and label planes.
      const surfaces=[]
      root.traverseVisible(node=>{
        if(node.isMesh&&!node.material.transparent)surfaces.push(node)
      })
      const [hit]=raycaster.intersectObjects(surfaces,false)
      for(let node=hit?.object;node;node=node.parent){
        if(node.userData.station)return node.userData.station
      }
      return null
    },
    animate(t){
      for(const run of activities)run(t)
      const d=(t%36)*half/18
      const [x,z,heading]=pose(d+7)
      van.position.set(x,.04,z)
      van.rotation.y=heading
      roll(d)
    }
  }
}
