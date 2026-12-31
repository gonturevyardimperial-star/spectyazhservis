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
    const model=workcells[id](hall,kit,{campus:true})
    if(id==='welding')welding=model
    activities.push(model.animate)
    anchors[id]=[x*scale,3.98*scale,(z-2.46)*scale]
  }
  for(const [key,[x,y,z]] of Object.entries(welding.anchors)){
    anchors[key]=[x*scale,(y+.045)*scale,(z-10.65-2.46)*scale]
  }
  const road=kit.asphalt(),lawn='#737c60',grass='#667358',stone='#a39f96',paint='#e2b039'
  const bright=glow('#fff7df')
  // Recessed common slab. The floors sit flush with the apron.
  box(site,dark,68.85,1.22,42.92,0,-.96,2.62,.39)
  box(site,steel,68.68,.37,42.77,0,-.49,2.62,.24)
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
    box(site,'#dcd7ca',1.13,.017,.088,x,.007,z).rotation.y=heading
  }
  for(const x of [-9.86,9.86])for(const z of [-1.19,21.11]){
    for(let i=-3;i<=3;i++)box(site,ice,2.021,.022,.248,x,.022,z+i*.49)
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
      // A flush channel grate leaves the exits clear for through traffic.
      box(site,steel,17.92,.052,.271,x,.013,z)
      for(let j=0;j<18;j++)box(site,dark,.811,.012,.118,x+(j-8.5)*.99,.049,z)
      for(const end of [-1,1])box(site,paint,.711,.024,.195,x+end*8.561,.067,z)
    }
    // Green strips with street lights separating the individual bays.
    for(const z of [-10.65,11.44]){
      const x=side*9.85
      box(site,stone,1.18,.24,12.39,x,.043,z)
      box(site,grass,1.02,.16,12.17,x,.176,z)
      for(const dz of [-4.25,4.23]){
        box(site,dark,.34,.47,.34,x,.45,z+dz)
        cyl(site,dark,.069,.094,3.8,x,2.16,z+dz,8)
        box(site,dark,.275,.143,1.209,x,4.08,z+dz+.51,.049)
        box(site,bright,.252,.047,.863,x,3.994,z+dz+.66)
      }
    }
  }
  // Pruned evergreens along the property line and planted lamp islands.
  const crown=new T.IcosahedronGeometry(1,1)
  function tree(x,z,size){
    const base=group(site,x,0,z)
    base.scale.setScalar(size)
    shadow(base,3.51,3.09,0,0,.81,.043)
    cyl(base,'#574434',.09,.157,1.79,0,.88,0,8)
    const vehicles=['#3d513d','#546448','#6d7950']
    for(let i=0;i<5;i++){
      const a=i*2.39+x*11,r=i===4?0:.476
      const part=mesh(base,crown,vehicles[Math.floor(i/2)],r*Math.cos(a),1.497+i*.274,r*Math.sin(a))
      part.scale.set(.735,.874,.682)
      part.rotation.set(a,.42*a,.239)
    }
  }
  for(const s of [-1,1]){
    for(let i=0;i<4;i++)tree((30.14+i%2*2.39)*s,-5.61-i*3.47,1.05+i*.148)
    for(const x of [-9.85,9.85]){
      const z=s<0?-10.65:11.44
      for(let i=0;i<5;i++){
        const bush=mesh(site,crown,i%2?'#3e503b':'#566746',x,.437,z+(i-2)*1.253)
        bush.scale.set(.472,.478,.837)
        bush.rotation.y=.176*i
      }
    }
    box(site,steel,.29,.88,14.12,33.88*s,.345,-10.92)
    box(site,silver,.29,.13,14.16,33.88*s,.881,-10.92)
    for(let i=0;i<7;i++)box(site,steel,.24,1.43,.24,33.88*s,.66,-17.65+i*2.21)
  }
  // One continuous overhead utility run and the STS entrance sign.
  for(const x of [-29.05,-9.86,9.86,29.05]){
    box(site,steel,.46,6.15,.52,x,3.05,-16.53)
    box(site,yellow,.58,1.38,.67,x,.69,-16.53)
  }
  box(site,steel,58.75,.34,.71,0,6.045,-16.53)
  box(site,silver,58.51,.165,.72,0,6.284,-16.53)
  for(const x of [-6.25,6.25])box(site,steel,.35,1.86,.33,x,6.91,-16.788)
  box(site,dark,16.932,2.113,.371,0,7.49,-16.56,.058)
  box(site,silver,17.008,.083,.46,0,8.558,-16.529)
  label(site,'СТС',3.263,1.511,-6.482,7.492,-16.357,dark,paint)
  label(site,'СПЕЦТЯЖСЕРВИС',12.357,1.421,1.821,7.496,-16.352,ice,dark)
  box(site,bright,16.513,.037,.106,0,8.488,-16.314)
  // Extend the front apron towards the viewer, keeping the service road clear.
  const extension=parkingPitch(true),apronZ=30.25+extension/2
  const apron=group(site,0,0,apronZ)
  apron.userData.station='queue'
  const queue=buildChassisParking(apron,kit,true)
  for(const [key,[x,y,z]] of Object.entries(queue.anchors)){
    anchors[key]=[x*scale,y*scale,(z+apronZ-2.46)*scale]
  }
  const deck=(...a)=>box(apron,...a)
  const deep='#292b2e',gold='#e4b339'
  deck(dark,53.6,1.22,12.58+extension,0,-.96,-.105,.298)
  deck(steel,53.49,.327,12.572+extension,0,-.5,-.102,.098)
  deck(road,53.37,.342,12.486+extension,0,-.184,-.085,.087)
  for(const side of [-1,1]){
    const x=side*23.58
    // Striped buffers, bright lane reflectors and bollards.
    deck(road,5.303,.082,11.826+extension,x,.023,0,.033)
    for(let i=0;i<21;i++){
      deck(gold,4.103,.026,.164,x,.086,-11.15+i*1.115).rotation.y=-side*.432
    }
    for(const z of [-11.9,0,11.9])for(const offset of [-1.829,1.829]){
      cyl(apron,deep,.343,.383,.349,x+offset,.239,z,8)
      cyl(apron,gold,.187,.219,1.423,x+offset,.848,z,8)
      for(const y of [.731,1.195])cyl(apron,deep,.214,.23,.184,x+offset,y,z,8)
    }
    // A P sign at either end keeps the lot legible from either side.
    const sign=group(apron,x,0,-1.23)
    shadow(sign,3.311,2.332,0,0,.88,.103)
    box(sign,stone,1.102,.526,1.033,0,.334,0,.074)
    cyl(sign,steel,.113,.169,3.772,0,2.104,0)
    cyl(sign,gold,.161,.169,.188,0,1.301,0)
    box(sign,deep,3.587,3.657,.182,0,4.409,.049,.077)
    box(sign,ice,3.465,3.514,.131,0,4.409,.216,.063)
    label(sign,'P',3.166,3.204,0,4.409,.296,ice,'#27537d')
    deck(stone,.279,.29,12.091+extension,side*26.372,.074,.022)
    deck(gold,.109,.034,11.631+extension,side*26.021,.098,.022)
    for(const z of [-9,-4.5,0,4.5,9])deck(ice,.215,.062,.358,side*26.375,.235,z)
    for(const u of [11.214,16.729,22.244])deck(steel,.052,1.161,.04,u*side,-.814,6.191+extension/2)
  }
  deck(deep,18.434,1.786,.412,0,-.646,5.986+extension/2,.156)
  deck(gold,17.963,.097,.151,0,.132,6.163+extension/2)
  label(apron,'СТОЯНКА ШАССИ',16.814,1.422,0,-.721,6.215+extension/2,ice,deep)
  for(const side of [-1,1]){
    deck(gold,.128,.045,11.792+extension,side*20.676,.063,0)
  }
  const van=moving(group(site))
  const roll=buildTransit(van,kit)
  shadow(van,6.8,3.15,0,0,.99,.049)
  const raycaster=new T.Raycaster()
  return {
    anchors,
    setOccupancy(posts,waiting,vehicles){welding.setOccupancy(posts,0,vehicles);queue.setWaiting(waiting,vehicles)},
    views:{
      all:[0,.98,3.96,-.065,.633,22.95,15.92],
      top:[0,.728,3.96,0,1.37,21.73,21.44],
      parking:[0,.984,10.39,-.054,.653,17.57,7.13],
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
        if(node.userData.spot==='queue')return 'queue'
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
