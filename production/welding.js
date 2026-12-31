// Four welding fixtures and six parking spaces. Only anonymous occupancy
// codes and a bounded queue length enter the model.
function buildWelding(root,kit){
  const {T,box,cyl,mesh,group,beam,label,glow,shadow}=kit
  const ink='#142f45',panel='#305577',rail='#487697',metal='#8fafc3',white='#eaf8f6'
  const gold='#ffbf26',coral='#fb6544',marine='#186eb0',aqua='#25c5ac'
  const light=glow('#f5fff3'),arc=glow('#d0ffff'),fire=glow('#ffb324')
  const anchors={queue:[0,2.46,3.8]},bays=[],parking=[]
  const b=(...a)=>box(root,...a)
  const views={
    all:[0,2.073,0,-.214,.628,21.92,14.4],
    posts:[0,1.82,-2.62,-.065,.51,18.96,9.25],
    queue:[0,1.04,3.7,-.096,.44,18.77,7.85],
    top:[0,.95,0,0,1.45,19.5,13.47]
  }

  // Cutaway foundation, indoor concrete and a separate asphalt apron.
  b(ink,18.3,.52,12.235,0,-.475,-.03,.112)
  b(rail,18.28,.228,12.27,0,-.255,0,.056)
  b('#a5c4d2',18.24,.177,12.216,0,-.089,0,.044)
  b('#526f89',18.13,.017,5.096,0,.005,3.513)
  for(const z of [-4.26,-2.35,-.44])b('#839fb0',18.1,.005,.023,0,.002,z)
  for(let i=0;i<36;i++)b(i%2?ink:gold,.503,.023,.264,-8.805+i*.503,.013,.819).rotation.y=-.28
  for(const z of [1.035,5.874])b('#ffe198',18,.018,.076,0,.021,z)
  for(let i=-3;i<=3;i++)b(white,.069,.018,4.14,i*2.914,.022,3.455)
  for(const x of [-7.285,-4.371,-1.457,1.457,4.371,7.285]){
    b(ink,1.53,.145,.142,x,.081,1.352,.027)
    for(const s of [-1,1])b(gold,.42,.148,.148,x+.413*s,.082,1.352)
    for(const s of [-1,1])b(white,.619,.017,.068,x+s*1.168,.021,5.519)
  }
  for(const x of [-7.29,-4.37,4.37,7.29]){
    for(const s of [-1,1])b(gold,.46,.106,.017,x+s*.16,-.453,6.141).rotation.z=s*.65
  }
  b(ink,3.735,.552,.057,0,-.401,6.113)
  label(root,'СТОЯНКА',3.216,.49,0,-.401,6.147,white,ink)

  // Tall rear wall with skylights, steel columns and a service truss.
  b(panel,18.181,4.59,.316,0,2.293,-5.932,.059)
  b('#c4dee4',17.84,3.292,.136,0,2.997,-5.727)
  b(aqua,17.92,.208,.128,0,1.389,-5.623)
  for(const i of [-2,-1,0,1,2]){
    const x=i*4.38
    b(ink,.281,5.161,.391,x,2.587,-5.479)
    b(rail,.114,4.558,.14,x,2.507,-5.282)
    b(gold,.406,.951,.511,x,.476,-5.432,.027)
    for(const y of [.271,.605])b(ink,.325,.104,.038,x,y,-5.163).rotation.z=-.392
    b(rail,.209,1.49,.288,x,4.489,-5.389)
  }
  for(const y of [4.57,5.08])b(ink,18.28,.158,.441,0,y,-5.469)
  for(let i=0;i<24;i++)beam(root,rail,[-8.976+i*.748,i%2?4.57:5.08,-5.423],[-8.228+i*.748,i%2?5.08:4.57,-5.423],.086)
  for(const y of [1.785,1.982])b(rail,17.76,.076,.124,0,y,-5.543)
  for(const i of [-1,0,1]){
    const x=4.38*i
    b(ink,.079,1.683,5.92,x,.853,-2.54)
    b('#4779a1',.093,1.395,5.731,x,.904,-2.528)
    b(gold,.124,.092,5.949,x,1.693,-2.535)
    b(ink,.139,1.794,.145,x,.89,.438)
    b(gold,.16,.214,.166,x,1.685,.438)
  }

  // A short chassis with an exposed ladder frame. The working bays carry a
  // second, wider subframe on the jig. Parked chassis face the open road.
  function chassis(node,c,loaded){
    const part=(...a)=>box(node,...a)
    shadow(node,3.44,6.622,0,.02,.97,.014)
    part(ink,1.59,.255,1.815,0,.449,-1.589)
    part(c,1.855,.695,1.735,0,.865,-1.662,.094)
    part(ink,1.772,.689,1.485,0,1.509,-1.566,.076)
    part('#4382a0',1.795,.515,1.317,0,1.532,-1.626,.059)
    part(c,1.806,.842,.212,0,1.525,-.877)
    part(ink,1.215,.472,.035,0,1.575,-.756)
    part('#5998b5',1.078,.341,.036,0,1.582,-.737)
    part(c,1.902,.242,1.745,0,1.94,-1.604,.099)
    part(ink,1.774,.052,.21,0,1.819,-2.406)
    part(ink,1.901,.196,.195,0,.529,-2.513)
    part(ink,1.033,.32,.107,0,.866,-2.497)
    for(const y of [.795,.93])part(metal,.863,.053,.064,0,y,-2.537)
    part(white,.489,.111,.048,0,.552,-2.602)
    part(ink,1.566,.157,.169,0,.555,2.473)
    part(metal,.975,.273,.749,0,.491,.161)
    for(const s of [-1,1]){
      part(white,.294,.193,.094,s*.705,.846,-2.529)
      part(gold,.093,.149,.106,s*.853,.849,-2.509)
      part(ink,.143,.286,.167,s*.938,1.521,-2.127)
      part(ink,.136,.169,3.308,s*.486,.671,.863)
      part(coral,.269,.108,.096,s*.585,.567,2.547)
      for(const z of [-1.76,1.622]){
        const wheel=(r,h,offset,color,n)=>{cyl(node,color,r,r,h,s*offset,.371,z,n).rotation.z=Math.PI/2}
        wheel(.371,.293,.785,'#192b3f',12)
        wheel(.231,.034,.94,metal,12)
        wheel(.118,.05,.961,ink,8)
      }
      if(loaded)part(marine,.124,.145,3.105,s*.719,.947,.93)
    }
    for(let i=0;i<5;i++){
      const z=-.437+i*.676
      part(panel,1.018,.12,.117,0,.68,z)
      if(loaded)part(metal,1.367,.101,.132,0,.943,z)
    }
    if(loaded){
      for(const z of [-.568,2.423])part(gold,1.576,.126,.068,0,.947,z)
      for(const s of [-1,1])part(ink,.087,.11,3.083,s*.534,.82,.931)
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
    anchors['weld'+(index+1)]=[x,2.95,-2.55]
    const g=group(root,x,0,-2.55)
    const p=(...a)=>box(g,...a)
    p('#7b9dae',3.94,.014,5.84,0,.007,-.078)
    p('#6686a0',2.441,.012,5.634,.154,.018,-.028)
    for(const s of [-1,1]){
      p(white,.063,.024,5.739,s*1.92,.022,-.079)
      p(ink,.162,.065,5.424,.156+s*.791,.037,-.047)
      p(gold,.725,.028,.106,s*1.591,.033,2.741)
      p(metal,.365,.096,.264,.156+s*.793,.062,-2.304)
    }
    for(let i=0;i<4;i++){
      const dx=(i-1.5)*.906
      p(panel,.894,1.015,.138,dx,3.846,-3.104)
      p('#86d7ed',.783,.786,.072,dx,3.849,-3.003)
      p(rail,.81,.058,.063,dx,3.828,-2.956)
    }
    p(ink,2.107,.848,.202,0,2.761,-2.916,.065)
    label(g,'ПОСТ '+(index+1),1.895,.643,0,2.766,-2.804,gold,ink)
    p(ink,2.851,.18,.592,0,4.547,-2.648)
    p(light,2.6,.096,.415,0,4.432,-2.487)
    // Bench, gas cylinders and welding carriage guide.
    p(ink,.509,1.054,1.061,1.613,.562,-.161)
    p(coral,.555,.102,1.135,1.613,1.113,-.161)
    for(let j=0;j<3;j++){
      p(coral,.446,.173,.089,1.614,.394+j*.236,.386)
      p(metal,.163,.052,.054,1.614,.394+j*.236,.445)
    }
    for(let k=0;k<2;k++){
      const z=-1.321-k*.465
      cyl(g,k?marine:aqua,.18,.18,1.19,1.621,.632,z,10)
      cyl(g,metal,.052,.18,.157,1.621,1.304,z,10)
      cyl(g,ink,.05,.05,.129,1.621,1.435,z,8)
      cyl(g,gold,.188,.188,.087,1.621,1.068,z,10)
    }
    p(ink,.557,.131,3.504,-1.528,.116,.789)
    for(const s of [-1,1])p(metal,.082,.063,3.454,-1.528+s*.154,.19,.789)
    const car=moving(group(g,.155,.066,-.025))
    chassis(car,[aqua,gold,coral,'#47a3e2'][index],true)
    const rig=moving(group(g,-1.528,.217,.59))
    box(rig,ink,.603,.16,.623,0,.086,0)
    cyl(rig,gold,.243,.279,.298,0,.303,0,12)
    // The robot traverses the left beam of the subframe on a linear guide.
    const tip=[.964,.871,0]
    const shoulder=[0,.482,0],elbow=[-.105,1.613,0],wrist=[.686,1.371,0]
    beam(rig,orange,shoulder,elbow,.258,.254,.025)
    beam(rig,orange,elbow,wrist,.196,.221,.028)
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
  for(let i=0;i<6;i++){
    const node=moving(group(root,(i-2.5)*2.914,.024,3.531))
    anchors['park'+i]=[node.position.x,2.1,3.54]
    node.rotation.y=Math.PI
    node.scale.setScalar(.792)
    chassis(node,[coral,'#21bfae','#eaeff3',gold,'#569ada','#f88d2b'][i],false)
    parking.push(node)
  }
  function setOccupancy(posts=[],waiting=0){
    bays.forEach(({car,flame},i)=>{
      const status=posts?.[i]
      car.visible=status===1||status===2
      flame.visible=status===2
    })
    const count=Number.isInteger(waiting)?clamp(waiting,0,6):0
    parking.forEach((node,i)=>{node.visible=i<count})
  }
  setOccupancy()
  return {views,anchors,setOccupancy,animate(t){for(const station of bays)station.animate(t)}}
}
