// An original scale workshop. T is the locally bundled Three.js namespace.
// Coordinates are in metres with +Y up, the open side of the shop faces +Z.
'use strict'
const steel='#444749', dark='#242628', silver='#b3b4b1', ice='#eeeee9', yellow='#e5b72e', teal='#436671', orange='#b94f20'
const clamp=(x,min=0,max=1)=>Math.max(min,Math.min(x,max))
const parkingColumns=6,parkingCapacity=parkingColumns*2
const parkingPitch=large=>large?13.5:5.75
const smooth=x=>clamp(x)**2*(3-2*clamp(x))
const moving=node=>{node.userData.moving=true;return node}
function makeKit(compact=false){
  const materials=new Map(), geometries=new Map()
  function mat(c){
    if(c.isMaterial)return c
    if(!materials.has(c))materials.set(c,new T.MeshStandardMaterial({color:c,roughness:.72,metalness:.04}))
    return materials.get(c)
  }
  function place(parent,o,x,y,z){parent.add(o);o.position.set(x,y,z);return o}
  function group(parent,x=0,y=0,z=0){return place(parent,new T.Group(),x,y,z)}
  function mesh(parent,g,c,x,y,z){
    const o=new T.Mesh(g,mat(c))
    o.castShadow=!o.material.transparent
    o.receiveShadow=true
    return place(parent,o,x,y,z)
  }
  function cached(key,build){
    if(!geometries.has(key))geometries.set(key,build())
    return geometries.get(key)
  }
  // Three subdivisions per side give a narrow bevel and a broad plane.
  function bevel(w,h,d,r){
    const g=new T.BoxGeometry(2,2,2,3,3,3),{position:p,normal:n}=g.attributes
    for(let i=0;i<p.count;i++){
      const v=new T.Vector3().fromBufferAttribute(p,i)
      const dir=new T.Vector3(...v.toArray().map(a=>Math.abs(a)>.9?Math.sign(a):0)).normalize()
      const vtx=[w,h,d].map((size,j)=>Math.sign(v.getComponent(j))*(size/2-r)+r*dir.getComponent(j))
      p.setXYZ(i,...vtx);n.setXYZ(i,dir.x,dir.y,dir.z)
    }
    return g
  }
  function box(parent,c,w,h,d,x,y,z,r=0){
    if(compact && Math.min(w,h,d)<.65)r=0
    const geo=cached(['box',w,h,d,r].join(),()=>r?bevel(w,h,d,Math.min(r,w/2,h/2,d/2)):new T.BoxGeometry(w,h,d))
    return mesh(parent,geo,c,x,y,z)
  }
  function cyl(parent,c,r1,r2,h,x,y,z,segments=16){
    if(compact)segments=Math.max(6,Math.ceil(segments*.55))
    return mesh(parent,cached(['cyl',r1,r2,h,segments].join(),()=>new T.CylinderGeometry(r1,r2,h,segments)),c,x,y,z)
  }
  function ball(parent,c,rx,ry,rz,x,y,z){
    const m=mesh(parent,cached('ball',()=>compact?new T.SphereGeometry(1,8,6):new T.SphereGeometry(1,12,8)),c,x,y,z)
    m.scale.set(rx,ry,rz);return m
  }
  function label(parent,text,w,h,x,y,z,fg=ice,bg=dark){
    const canvas=document.createElement('canvas')
    canvas.width=compact?256:512;canvas.height=clamp(Math.round(canvas.width*h/w),compact?32:48,canvas.width)
    const ctx=canvas.getContext('2d')
    if(bg&&bg!=='transparent'){ctx.fillStyle=bg;ctx.fillRect(0,0,canvas.width,canvas.height)}
    ctx.fillStyle=fg;ctx.textAlign='center';ctx.textBaseline='middle'
    ctx.font='900 '+Math.round(canvas.height*.74)+'px Arial, sans-serif'
    ctx.fillText(text,canvas.width/2,canvas.height*.54,canvas.width*.93)
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
    const m=mesh(parent,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}),x,y,z)
    m.castShadow=false;return m
  }
  function glow(c){return new T.MeshBasicMaterial({color:c})}
  function beam(parent,c,a,b,width,depth=width,r=0){
    const from=new T.Vector3(...a),to=new T.Vector3(...b)
    const bar=box(parent,c,width,from.distanceTo(to),depth,...from.clone().lerp(to,.5).toArray(),r)
    bar.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),to.sub(from).normalize())
    return bar
  }
  const shade=document.createElement('canvas');shade.width=shade.height=128
  const ctx=shade.getContext('2d'),gradient=ctx.createRadialGradient(64,64,5,64,64,64)
  for(const [k,a] of [[0,.78],[.4,.62],[.75,.24],[1,0]])gradient.addColorStop(k,'rgba(16,12,10,'+a+')')
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128)
  const map=new T.CanvasTexture(shade)
  function shadow(parent,w,d,x,z,opacity=.7,y=.022){
    const o=mesh(parent,new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity}),x,y,z)
    o.rotation.x=-Math.PI/2;o.castShadow=false;return o
  }
  return garageKit({T,box,cyl,ball,mat,mesh,group,label,glow,beam,shadow},compact)
}

// Bake stationary pieces relative to the nearest station or moving joint. This leaves
// a single draw call per rigid part, even for hundreds of coloured details.
function batch(root){
  root.updateMatrixWorld(true)
  const batches=new Map(),material=new T.MeshPhongMaterial({vertexColors:true,specular:0x151619,shininess:29})
  function visit(o,joint){
    if(o.userData.cutaway||o.userData.moving||o.userData.station||o.userData.spot||o.userData.vehicle)joint=o
    if(o.isMesh && o!==joint && o.material.isMeshStandardMaterial && !o.material.userData.finish && !o.material.map && !o.material.transparent && !o.material.emissive.getHex() && o.material.side===T.FrontSide){
      if(!batches.has(joint))batches.set(joint,[])
      batches.get(joint).push(o)
    }
    for(const child of o.children)visit(child,joint)
  }
  visit(root,root)
  const vec=new T.Vector3()
  for(const [joint,list] of batches){
    const inv=joint.matrixWorld.clone().invert()
    const size=list.reduce((n,m)=>n+m.geometry.attributes.position.count,0)
    const pos=new Float32Array(size*3),norm=new Float32Array(size*3),color=new Float32Array(size*3),indices=[]
    let cursor=0
    for(const m of list){
      const g=m.geometry,base=cursor
      const transform=new T.Matrix4().multiplyMatrices(inv,m.matrixWorld)
      const normal=new T.Matrix3().getNormalMatrix(transform)
      for(let i=0;i<g.attributes.position.count;i++){
        vec.fromBufferAttribute(g.attributes.position,i).applyMatrix4(transform).toArray(pos,3*cursor)
        vec.fromBufferAttribute(g.attributes.normal,i).applyNormalMatrix(normal).toArray(norm,3*cursor)
        m.material.color.toArray(color,3*cursor++)
      }
      if(g.index){for(const i of g.index.array)indices.push(base+i)}
      else for(let i=base;i<cursor;i++)indices.push(i)
      m.removeFromParent()
    }
    const g=new T.BufferGeometry()
    for(const [name,array] of [['position',pos],['normal',norm],['color',color]])g.setAttribute(name,new T.BufferAttribute(array,3))
    g.setIndex(indices)
    const combined=new T.Mesh(g,material);combined.castShadow=combined.receiveShadow=true
    joint.add(combined)
  }
}

function buildShop(root,kit){
  const {box,cyl,group,beam,label,glow,shadow}=kit
  const blue='#43505c',rail='#555454',lime=glow('#baa98e'),lamp=glow('#fffddd')
  const fans=[]
  kit.room(root)
  box(root,kit.asphalt(),18,.01,2.52,0,.004,4.35)
  for(const z of [3.04,5.66])box(root,'#ffec93',18.05,.014,.078,0,.009,z)
  for(let x=-8.5;x<=8.6;x+=1.35)box(root,ice,.72,.012,.08,x,.009,4.35)
  for(const x of [-7.65,7.65])for(let i=-1;i<=1;i++)for(const dir of [-1,1]){
    box(root,ice,.1,.015,.52,x+.34*i,.013,4.35+.19*dir).rotation.y=(x<0?1:-1)*dir*.65
  }
  for(const x of [-3.65,3.65])for(const z of [-1.52,1.52]){
    box(root,yellow,1.35,.02,.1,x,.011,z)
    box(root,yellow,.1,.02,.56,x+Math.sign(x)*.63,.011,z-Math.sign(z)*.25)
  }
  for(const z of [-.9,.9]){
    box(root,steel,8.5,.018,.58,0,.011,z)
    for(const side of [-1,1])box(root,silver,8.45,.018,.044,0,.012,z+.27*side)
  }
  shadow(root,13,4.4,0,0,.96)
  shadow(root,9,3.4,0,.1,.93)
  kit.shutter(root,-1.92,4.49,4.32)
  for(const x of [-6.6,-1.92,3.8,7.3]){
    box(root,steel,2.82,.11,.41,x,5.25,-5.59)
    box(root,lamp,2.58,.075,.22,x,5.21,-5.39)
  }
  for(const x of [-4.33,.49]){
    box(root,steel,.14,4.25,.25,x,2.14,-5.54)
    for(let i=0;i<5;i++)box(root,yellow,.13,.177,.015,x,.29+i*.339,-5.405).rotation.z=.22
  }
  for(const x of [-7.6,-5.86]){
    const rotor=moving(group(root,x,2.72,-5.12));fans.push(rotor)
    box(root,steel,1.6,1.64,.19,x,2.72,-5.4,.06)
    cyl(root,dark,.725,.725,.15,x,2.72,-5.23,32).rotation.x=Math.PI/2
    for(let i=0;i<6;i++){
      const blade=group(rotor);blade.rotation.z=i*Math.PI/3
      box(blade,silver,.24,.47,.08,0,.38,0,.04).rotation.y=.32
    }
    cyl(root,yellow,.16,.16,.15,x,2.72,-5,16).rotation.x=Math.PI/2
  }
  // Racked bins, tool chests and compressed air cylinders.
  for(const x of [2.64,6.76]){
    shadow(root,5,2.2,x,-4.56)
    for(const dx of [-1.5,1.5])for(const dz of [-.53,.53])box(root,rail,.112,3.58,.112,x+dx,1.79,-4.6+dz)
    for(let level=0;level<3;level++){
      const y=.18+level*1.14
      box(root,orange,3.2,.14,1.18,x,y,-4.56,.025)
      for(let i=-1;i<=1;i++){
        const color=['#ab8c68','#70523f',blue,'#a67854','#807971'][(level*2+i+(x>4?2:1))%5]
        const bx=x+.96*i,h=i===1?.46:.67
        box(root,color,.82,h,.84,bx,y+h/2+.07,-4.56,.05)
        box(root,color,.88,.12,.87,bx,y+h+.05,-4.56,.02)
        box(root,dark,.3,.085,.025,bx,y+h-.085,-4.13,.01)
        box(root,ice,.23,.1,.018,bx-.15,y+.22,-4.126)
      }
    }
  }
  for(const x of [-7.97,-7.41,-6.85]){
    cyl(root,teal,.24,.235,1.44,x,.77,-3.97)
    cyl(root,silver,.11,.24,.23,x,1.6,-3.97)
    cyl(root,dark,.06,.06,.21,x,1.81,-3.97)
    cyl(root,orange,.13,.13,.043,x,1.91,-3.97)
    for(let i=0;i<2;i++)cyl(root,yellow,.25,.25,.075,x,1.15+i*.14,-3.97)
  }
  for(const [x,z,c] of [[-6.64,-1.38,'#872e20'],[7.93,-1.1,teal]]){
    shadow(root,3.8,1.86,x,z)
    box(root,c,1.91,1.33,.89,x,.69,z,.08)
    box(root,dark,2,.14,.94,x,1.39,z,.04)
    for(let j=0;j<4;j++){
      box(root,steel,1.7,.089,.08,x,.37+j*.265,z+.45,.025)
      box(root,silver,1.48,.04,.063,x,.39+j*.265,z+.52)
    }
    box(root,yellow,.51,.27,.54,x+.56,1.585,z,.035)
    box(root,lime,.11,.24,.11,x-.57,1.61,z)
  }
  return t=>fans.forEach(f=>{f.rotation.z=-t*2.7})
}

function buildTruck(parent,kit){
  const {T,group,box,cyl,mat}=kit
  const ink='#222224',rubber='#181715',tread='#272525',slate='#454444',steel='#858586',silver='#c5c6c6'
  const aqua='#e6e3de',teal='#858685',shine='#f9f8f6',sun='#bf9d4c',orange='#c47524',blue='#404956'
  const base=group(parent),pi=Math.PI
  const B=(...args)=>box(base,...args)
  const glow=(a,b)=>new T.MeshStandardMaterial({color:a,emissive:b,emissiveIntensity:.65,roughness:.43})
  const lamp=glow('#fff7ca','#fff1ad'),indicator=glow('#ffb31e','#ff6200'),stop=glow('#f34d42','#cf1a12')
  function mesh(geo,color,x=0,y=0,z=0){
    const node=new T.Mesh(geo,color.isMaterial?color:mat(color))
    node.position.set(x,y,z);node.castShadow=node.receiveShadow=true
    base.add(node)
    return node
  }
  function disk(color,r,depth,x,y,z,n=24){
    const part=cyl(base,color,r,r,depth,x,y,z,n)
    part.rotation.x=pi/2
    return part
  }
  // Loft rounded horizontal profiles, varying the hood rake and corner radius.
  function shell(color,...levels){
    const points=[],faces=[]
    levels.forEach(([y,left,right,half,r],i)=>{
      for(let corner=0;corner<4;corner++){
        const cx=corner===0||corner===3?right-r:left+r,cz=corner<2?half-r:r-half
        for(let j=0;j<=3;j++){
          const a=pi*(corner/2+j/6)
          points.push(cx+Math.cos(a)*r,y,cz+Math.sin(a)*r)
        }
      }
      const start=i*16
      if(i)for(let k=0;k<16;k++){
        const a=start+k,b=start+(k+1)%16
        faces.push(a-16,a,b,b,b-16,a-16)
      }
      if(!i||i===levels.length-1)for(let k=1;k<15;k++){
        faces.push(start,start+(i?k+1:k),start+(i?k:k+1))
      }
    })
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
    geo.setIndex(faces)
    const flat=geo.toNonIndexed()
    geo.dispose();flat.computeVertexNormals()
    mesh(flat,color)
  }
  // Frame, suspension and six chamfered tyres with inset wheel centres.
  B(rubber,7.77,.27,1.36,-.09,.73,0)
  for(const x of [-2.97,1.6,2.88])disk(ink,.133,2,x,.55,0,12)
  const tyreGeo=new T.LatheGeometry([
    [.30,-.20],[.46,-.20],[.53,-.161],[.55,-.123],[.55,.123],[.53,.161],[.46,.20],[.30,.20],[.30,-.20]
  ].map(([x,y])=>new T.Vector2(x,y)),28)
  function arch(x,s,width,top,bottom,color,z,depth){
    const path=new T.Shape()
    for(let i=0;i<=16;i++){
      const a=i*pi/16
      const u=(i<8?width:0)+Math.cos(a)*top,v=Math.sin(a)*top
      if(i===0)path.moveTo(u,v)
      else if(i===8){path.lineTo(width,top);path.lineTo(0,top)}
      else path.lineTo(u,v)
    }
    for(let i=16;i>=0;i--){
      const a=i*pi/16
      if(i===8){path.lineTo(0,bottom);path.lineTo(width,bottom)}
      else path.lineTo((i<8?width:0)+Math.cos(a)*bottom,Math.sin(a)*bottom)
    }
    path.closePath()
    mesh(new T.ExtrudeGeometry(path,{depth,bevelEnabled:false}),color,x,.55,s*z-depth/2)
  }
  for(const s of [-1,1]){
    for(const x of [-2.97,1.6,2.88]){
      mesh(tyreGeo,rubber,x,.55,s*.954).rotation.x=pi/2
      for(let j=0;j<20;j++){
        const a=j*pi/10
        B(tread,.08,.019,.296,x+.54*Math.cos(a),.55+.54*Math.sin(a),s*.954).rotation.z=a-pi/2
      }
      disk(ink,.333,.425,x,.55,s*.954)
      disk(silver,.294,.033,x,.55,s*1.173)
      disk(steel,.240,.023,x,.55,s*1.192)
      disk(ink,.146,.035,x,.55,s*1.21,16)
      disk(sun,.100,.025,x,.55,s*1.231,12)
      for(let i=0;i<8;i++){
        const a=pi*i/4
        disk(ink,.037,.02,x+.201*Math.cos(a),.55+.201*Math.sin(a),s*1.204,8)
      }
    }
    arch(-2.97,s,0,.68,.57,ink,.98,.46)
    arch(-2.97,s,0,.657,.608,aqua,1.209,.027)
    arch(1.6,s,1.28,.65,.574,ink,.985,.45)
    arch(1.6,s,1.28,.635,.606,steel,1.21,.021)
    for(const x of [-2.315,3.535])B(rubber,.049,.364,.416,x,.394,s*.968)
    B(slate,7.72,.167,.112,-.04,.96,s*.679)
    // Hydraulic lift linkage, tool lockers, fuel tank and steel tie bands.
    B(ink,2.37,.17,.13,-.27,1.082,s*.829,.04)
    B(orange,1.68,.083,.05,-.228,1.10,s*.913)
    B(ink,1.22,.578,.48,-1.022,.649,s*.878,.065)
    B(blue,1.107,.457,.038,-1.022,.649,s*1.123,.015)
    B(silver,.24,.082,.038,-1.022,.765,s*1.151,.013)
    for(const x of [-1.385,-.658])B(steel,.145,.05,.05,x,.421,s*1.133)
    B(silver,1.155,.563,.579,.284,.663,s*.833,.11)
    for(const x of [-.031,.599])B(slate,.075,.577,.6,x,.663,s*.84,.034)
    B(ink,.17,.66,.37,3.86,.751,s*.842,.03)
  }
  B(ink,1.21,.4,1.22,3.446,.764,0,.065)
  B(slate,.157,.21,2.206,4.004,.502,0,.033)
  for(const s of [-1,1]){
    B(ink,.166,.18,.59,4.008,.853,s*.814,.04)
    B(stop,.045,.112,.35,4.098,.853,s*.89,.021)
    B(indicator,.042,.112,.105,4.098,.853,s*.624,.02)
  }
  // Flat deck. Ribs and yellow end rails finish flush at y=1.40.
  B(ink,5.79,.187,2.375,1.325,1.267,0,.034)
  B(blue,5.79,.046,2.428,1.325,1.351,0)
  for(let i=-8;i<=8;i++)B(blue,5.565,.026,.097,1.325,1.387,i*.13)
  for(const s of [-1,1]){
    B('#444f53',5.635,.214,.087,1.325,1.277,s*1.16,.025)
    B(steel,5.625,.022,.099,1.325,1.389,s*1.16)
    for(let j=0;j<8;j++){
      const x=-1.298+j*.695
      B(ink,.197,.075,.024,x,1.261,s*1.204,.01)
      B(sun,.298,.05,.018,x+.359,1.29,s*1.21)
    }
    B(sun,.127,.23,2.44,1.325+s*2.8615,1.285,0,.025)
  }
  // Rounded cab-over body, dark window gaskets and swept windscreen.
  B(teal,.679,.801,2.157,-3.768,.846,0,.137)
  B(teal,.71,.826,2.162,-2.047,.836,0,.123)
  shell(aqua,[1.125,-4.097,-1.695,1.079,.15],[1.247,-4.126,-1.68,1.102,.182],[1.622,-4.113,-1.68,1.102,.18],[1.718,-4.084,-1.71,1.092,.17])
  shell(ink,[1.703,-4.093,-1.715,1.098,.17],[2.534,-3.863,-1.743,1.073,.176])
  shell('#275570',[1.765,-4.088,-1.725,1.101,.17],[2.465,-3.895,-1.75,1.078,.17])
  shell('#387794',[2.136,-3.986,-1.74,1.091,.17],[2.46,-3.898,-1.75,1.081,.17])
  shell(teal,[2.528,-3.893,-1.741,1.099,.178],[2.619,-3.954,-1.735,1.117,.18])
  shell(aqua,[2.614,-3.953,-1.735,1.117,.18],[2.745,-3.895,-1.77,1.096,.197],[2.829,-3.726,-1.89,.958,.225])
  B(ink,.175,.081,1.977,-3.91,2.523,0,.034)
  B(shine,.055,.027,1.78,-3.977,2.554,0,.012)
  for(const s of [-1,1]){
    B(aqua,.324,.96,.315,-1.89,2.076,s*.948,.061)
    B(ink,.074,.818,.046,-2.051,2.11,s*1.083)
    B(ink,.125,.869,.127,-3.838,2.11,s*1.038,.039).rotation.z=-.249
    B(aqua,.083,.875,.111,-3.872,2.11,s*1.065,.038).rotation.z=-.249
    // Door, diagonal fleet flashes, fuel step and side mirror.
    B(teal,.019,.9,.026,-2.047,1.265,s*1.098)
    B(ink,.238,.076,.044,-2.248,1.531,s*1.108,.019)
    B(silver,.148,.019,.045,-2.25,1.54,s*1.132)
    B(sun,1.198,.099,.022,-3.292,1.351,s*1.106)
    for(let i=0;i<2;i++)B(sun,.091,.245,.023,-2.641+i*.178,1.414,s*1.11).rotation.z=-.45
    B(ink,.653,.592,.19,-2.044,.702,s*1.031,.052)
    for(const y of [.5,.755,.999])B(silver,.53,.051,.172,-2.018,y,s*1.076,.021)
    B(indicator,.143,.073,.043,-3.942,1.293,s*1.087,.018)
    B(ink,.081,.099,.254,-3.811,2.135,s*1.11,.034)
    B(ink,.191,.396,.145,-3.769,2.027,s*1.177,.059)
    B(teal,.147,.289,.081,-3.776,2.032,s*1.207,.034)
    B('#9ad8ec',.021,.285,.078,-3.678,2.031,s*1.171)
    B(ink,.046,.039,.644,-4.074,1.829,s*.459,.012).rotation.x=s*.061
    B(ink,.038,.033,.326,-4.087,1.785,s*.626).rotation.x=s*-.35
    B('#95def0',.049,.026,.404,-3.949,2.34,s*.542,.011)
    for(const [x,w] of [[-3.375,.097],[-3.223,.033]]){
      B('#609bb1',w,.32,.012,x,2.29,s*1.092).rotation.z=-.55
    }
  }
  // Front fascia, layered grille and protective bumper.
  B(ink,.124,.615,2.092,-4.086,1.135,0,.06)
  B(aqua,.131,.231,2.012,-4.094,1.49,0,.062)
  for(let j=0;j<3;j++)B(slate,.045,.061,1.112,-4.149,.932+j*.153,0,.022)
  B(ink,.207,.324,2.216,-4.122,.673,0,.081)
  B(sun,.169,.207,2.118,-4.165,.703,0,.057)
  B(ink,.026,.151,.751,-4.237,.675,0,.01)
  B(slate,.099,.116,1.311,-4.116,.464,0,.034)
  for(const s of [-1,1]){
    B(teal,.101,.45,.434,-4.107,1.101,s*.807,.047)
    B(ink,.127,.27,.446,-4.127,1.134,s*.802,.048)
    B(lamp,.074,.155,.296,-4.179,1.136,s*.766,.032)
    B(indicator,.052,.149,.061,-4.168,1.136,s*.973,.022)
    B(slate,.073,.101,.245,-4.186,.929,s*.765,.025)
    B(ink,.039,.148,.247,-4.2305,.696,s*.833,.015)
    B(sun,.044,.069,.209,-4.165,1.494,s*.084,.02).rotation.x=s*.38
  }
  // Low amber light bar with a gentle alternating pulse.
  B(ink,.347,.102,1.584,-2.988,2.864,0,.041)
  B(silver,.299,.113,.794,-2.988,2.948,0,.049)
  const beacons=[glow('#ff9f20','#ff6705'),glow('#ff9f20','#ff6705')]
  beacons.forEach((light,i)=>{
    const pod=B(light,.312,.182,.463,-2.988,2.989,(2*i-1)*.551,.063)
    pod.userData.moving=true
  })
  return t=>{
    const blink=Math.cos(t*5)
    beacons[0].emissiveIntensity=.59+.53*blink
    beacons[1].emissiveIntensity=.59-.53*blink
  }
}
function buildForklift(parent,kit){
  const {T,group,box,cyl,ball,label}=kit
  const ink='#142f45', tyre='#203448', grey='#516e85', steel='#adc7d0', chalk='#fff6d8'
  const gold='#ffbc27', lemon='#ffdb51', orange='#ed711c', mint='#37c6ad', red='#ef4733'
  const tau=Math.PI*2
  const moving=(p,x=0,y=0,z=0)=>{
    const g=group(p,x,y,z)
    g.userData.moving=true
    return g
  }
  const spindle=(g,c,r,h,x,y,z,n=16)=>{
    const part=cyl(g,c,r,r,h,x,y,z,n)
    part.rotation.x=Math.PI/2
    return part
  }
  const rod=(g,c,r,from,to,n=8)=>{
    const a=new T.Vector3(...from), b=new T.Vector3(...to)
    const v=b.clone().sub(a), m=a.add(b).multiplyScalar(.5)
    const part=cyl(g,c,r,r,v.length(),m.x,m.y,m.z,n)
    part.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.normalize())
    return part
  }

  // Counterweight, battery cover and step.
  box(parent,ink,1.93,.29,.88,.06,.36,0,.09)
  box(parent,orange,1.86,.24,.89,.086,.51,0,.09)
  box(parent,gold,1.59,.18,.89,.02,.66,0,.065)
  box(parent,gold,.78,.62,.97,.694,.693,0,.14)
  box(parent,ink,.68,.095,.95,.742,.948,0,.043)
  box(parent,lemon,.61,.082,.86,.744,1.016,0,.04)
  box(parent,ink,.13,.26,1,1.0,.375,0,.055)
  box(parent,grey,.66,.08,.8,.075,.766,0,.032)
  box(parent,ink,.56,.11,.73,.147,.858,0,.047)
  box(parent,ink,.135,.58,.705,.382,1.102,0,.055).rotation.z=-.12
  for(const s of [-1,1]){
    box(parent,ink,.62,.12,.19,.01,.367,.47*s,.035)
    box(parent,steel,.47,.03,.13,.01,.439,.49*s)
    for(let i=0;i<5;i++) box(parent,grey,.035,.01,.124,-.18+i*.09,.456,.49*s)
    box(parent,ink,.55,.18,.051,.003,.627,.452*s,.024)
    for(let j=0;j<4;j++) box(parent,lemon,.062,.157,.01,-.185+.119*j,.627,.483*s).rotation.z=-.48
    box(parent,gold,.795,.13,.22,-.558,.721,.485*s,.04)
    box(parent,ink,.688,.046,.2,-.558,.654,.487*s)
    box(parent,ink,.56,.223,.053,.695,.794,.491*s,.025)
    label(parent,'СТС',.429,.163,.697,.793,.52*s,lemon,ink).rotation.y=s<0?Math.PI:0
    box(parent,red,.072,.126,.14,1.055,.832,.352*s,.029)
  }
  for(let i=0;i<4;i++) box(parent,ink,.018,.034,.435,1.088,.639+i*.066,0)

  const wheels=[]
  for(const s of [-1,1]) for(const front of [true,false]){
    const r=front?.316:.28
    const wheel=moving(parent,front?-.598:.674,r,.507*s)
    wheels.push({wheel,r})
    spindle(wheel,tyre,r-.013,.203,0,0,0,20)
    spindle(wheel,ink,r-.04,.216,0,0,0,20)
    for(let i=0;i<16;i++){
      const a=i*tau/16
      const lug=box(wheel,ink,r*.225,.022,.187,-Math.sin(a)*(r-.01),Math.cos(a)*(r-.01),0)
      lug.rotation.z=a
    }
    spindle(wheel,steel,r*.58,.033,0,0,.104*s)
    spindle(wheel,gold,r*.444,.018,0,0,.116*s)
    spindle(wheel,ink,.061,.024,0,0,.12*s,10)
    for(let i=0;i<5;i++){
      const a=i*tau/5
      spindle(wheel,ink,.014,.017,r*.335*Math.cos(a),r*.335*Math.sin(a),s*.121,6)
    }
  }

  // Roll cage with an open side, work lamps and amber beacon.
  for(const s of [-1,1]){
    rod(parent,ink,.054,[-.555,.754,s*.442],[-.47,1.994,s*.442])
    rod(parent,ink,.058,[.496,.94,s*.442],[.447,1.994,s*.442])
    box(parent,ink,.14,.121,.149,-.563,1.932,s*.343,.026)
    box(parent,chalk,.032,.081,.111,-.638,1.933,s*.343,.013)
    box(parent,orange,.099,.26,.08,.496,1.148,s*.447,.021).rotation.z=.04
  }
  box(parent,ink,1.252,.119,1.085,-.008,2.008,0,.049)
  box(parent,gold,1.24,.088,1.087,-.008,2.074,0,.039)
  for(const z of [-.32,-.16,0,.16,.32]) box(parent,lemon,.72,.023,.052,-.023,2.123,z)
  cyl(parent,ink,.128,.14,.06,.34,2.152,0,12)
  const beaconMat=new T.MeshStandardMaterial({color:'#ff8425',emissive:'#ff880d',emissiveIntensity:.3,roughness:.38})
  const beacon=cyl(parent,beaconMat,.086,.105,.139,.34,2.246,0,14)
  beacon.userData.moving=true
  box(parent,chalk,.027,.077,.009,.301,2.249,.089,.003)

  // Driver. Head is turned slightly toward the near side of the road.
  const driver=group(parent,.04,0,0)
  const suit='#2873a1', vest='#ff762b', skin='#da9566', hair='#603c32'
  for(const s of [-1,1]){
    const z=.113*s
    box(driver,ink,.412,.16,.188,-.082,.989,z,.07)
    rod(driver,suit,.091,[-.251,.972,z],[-.372,.692,z])
    box(driver,ink,.235,.104,.18,-.411,.719,z,.046)
  }
  ball(driver,suit,.212,.274,.261,.05,1.235,0)
  cyl(driver,vest,.214,.194,.363,.04,1.211,0,12)
  cyl(driver,chalk,.212,.208,.052,.04,1.14,0,12)
  for(const s of [-1,1]){
    rod(driver,chalk,.023,[-.138,1.14,.097*s],[-.089,1.398,.176*s])
    ball(driver,suit,.104,.102,.107,.041,1.33,.202*s)
    rod(driver,suit,.078,[.042,1.334,.207*s],[-.084,1.172,.237*s])
    ball(driver,suit,.079,.077,.08,-.084,1.172,.237*s)
    rod(driver,vest,.066,[-.084,1.172,.237*s],[-.318,1.287,.142*s])
    ball(driver,ink,.067,.067,.067,-.325,1.287,.138*s)
  }
  rod(parent,ink,.057,[-.536,.724,0],[-.319,1.248,0])
  const steering=group(parent,-.293,1.271,0)
  steering.rotation.z=-.41
  for(let i=0;i<10;i++){
    const a=i*tau/10,b=(i+1)*tau/10
    rod(steering,ink,.021,[.155*Math.cos(a),0,.155*Math.sin(a)],[.155*Math.cos(b),0,.155*Math.sin(b)],6)
  }
  box(steering,ink,.046,.04,.307,0,0,0)
  const head=group(driver,-.008,1.605,0)
  head.rotation.y=.56
  cyl(head,skin,.082,.083,.177,0,-.196,0,10)
  ball(head,skin,.182,.195,.181,0,0,0)
  ball(head,hair,.121,.147,.174,.089,.044,0)
  for(const s of [-1,1]){
    ball(head,skin,.047,.061,.036,.035,-.004,.172*s)
    ball(head,ink,.018,.03,.018,-.166,.014,.071*s)
    ball(head,chalk,.008,.009,.008,-.18,.023,.071*s)
  }
  ball(head,skin,.038,.034,.031,-.18,-.026,0)
  rod(head,hair,.011,[-.157,-.085,-.032],[-.154,-.085,.024],6)
  rod(head,hair,.011,[-.154,-.085,.024],[-.152,-.072,.049],6)
  ball(head,gold,.218,.173,.221,0,.112,0)
  cyl(head,lemon,.23,.242,.043,-.021,.106,0,16)
  ball(head,lemon,.173,.026,.228,-.10,.094,0)
  ball(head,lemon,.196,.091,.045,-.004,.209,0)

  // Fixed uprights with a chrome hydraulic piston, moving carriage and pallet.
  for(const s of [-1,1]){
    box(parent,ink,.119,1.716,.095,-.872,1.065,.375*s,.023)
    box(parent,grey,.041,1.658,.054,-.946,1.067,.375*s)
    rod(parent,ink,.05,[-.892,.323,.34*s],[-.609,.684,.34*s])
  }
  box(parent,ink,.131,.118,.838,-.87,1.92,0,.019)
  box(parent,grey,.132,.148,.742,-.87,.327,0,.016)
  cyl(parent,grey,.096,.096,.79,-.903,.785,0,10)
  const lift=moving(parent,-.981,.52,0)
  cyl(lift,steel,.05,.05,.709,.078,.494,0,10)
  box(lift,ink,.115,.11,.878,0,.832,0,.016)
  box(lift,ink,.125,.103,.872,0,.094,0,.014)
  for(const s of [-1,1]){
    box(lift,grey,.099,.862,.096,-.024,.421,.302*s,.017)
    box(lift,steel,1.127,.059,.127,-.556,0,.302*s,.013)
    box(lift,orange,.126,.135,.164,.005,.753,.385*s,.019)
  }
  const pallet=group(lift,-.623,.03,0)
  const wood='#e99d4e', pine='#ffca79', seam='#965637'
  for(const z of [-.49,0,.49]){
    box(pallet,seam,1.113,.105,.12,0,.029,z)
    box(pallet,wood,1.13,.052,.148,0,-.036,z)
  }
  for(let i=0;i<6;i++) box(pallet,pine,.174,.057,1.106,-.475+i*.19,.103,0)
  box(pallet,ink,1.045,.487,.987,0,.383,0,.029)
  for(const s of [-1,1]){
    for(let r=0;r<3;r++){
      box(pallet,r===1?wood:pine,1.027,.149,.038,0,.221+.164*r,s*.504)
      box(pallet,r===1?wood:pine,.045,.149,.974,s*.52,.221+.164*r,0)
    }
    box(pallet,grey,1.105,.063,.071,0,.635,.503*s,.014)
    box(pallet,grey,.076,.063,.964,s*.517,.635,0,.014)
    for(const k of [-1,1]){
      box(pallet,ink,.087,.552,.081,.483*k,.403,.508*s,.01)
      for(const y of [.192,.601]) spindle(pallet,steel,.019,.016,.483*k,y,.55*s,6)
    }
    // A diagonal crate brace and a printed handling mark.
    box(pallet,wood,.904,.078,.029,0,.378,.538*s).rotation.z=.425
    box(pallet,chalk,.277,.239,.023,-.247,.404,.561*s)
    for(const x of [-.297,-.203]){
      box(pallet,ink,.026,.104,.01,x,.407,.578*s)
      for(const f of [-1,1]) box(pallet,ink,.026,.067,.01,x+.019*f,.444,.578*s).rotation.z=.72*f
    }
    box(pallet,ink,.16,.017,.01,-.25,.331,.578*s)
  }
  // Steel sprocket, a pair of flanged pipes and a mint tool case.
  const gear=group(pallet,-.166,.693,.217)
  gear.rotation.y=.17
  spindle(gear,grey,.218,.131,0,0,0)
  for(let i=0;i<12;i++){
    const a=i*tau/12
    box(gear,grey,.071,.066,.131,-Math.sin(a)*.232,Math.cos(a)*.232,0).rotation.z=a
  }
  spindle(gear,steel,.146,.145,0,0,0)
  spindle(gear,ink,.076,.155,0,0,0,12)
  for(const z of [-.32,-.051]){
    cyl(pallet,grey,.084,.085,.275,.278,.682,z,12)
    cyl(pallet,steel,.116,.116,.047,.278,.822,z,12)
    cyl(pallet,ink,.064,.064,.013,.278,.85,z,12)
  }
  box(pallet,mint,.516,.245,.324,-.167,.699,-.268,.038)
  box(pallet,ink,.522,.023,.33,-.167,.77,-.268)
  box(pallet,ink,.221,.044,.068,-.167,.874,-.268,.017)
  for(const x of [-.25,-.084]) box(pallet,ink,.044,.062,.068,x,.839,-.268)
  const smooth=u=>{u=Math.min(1,Math.max(0,u));return u*u*(3-2*u)}
  return t=>{
    const f=t%18
    const run=10*(smooth(f/7)-smooth((f-9)/7))
    for(const {wheel,r} of wheels) wheel.rotation.z=run/r
    lift.position.y=.52+.481*(smooth((f-7.15)/1.7)-smooth((f-16.15)/1.7))
    beaconMat.emissiveIntensity=.24+2.6*Math.pow(.5+.5*Math.cos(tau*f*2),3)
  }
}

function buildHoist(root,kit){
  const {group,box,cyl,beam,label,glow,shadow}=kit
  const z=-2.65
  for(const x of [-7.93,7.93]){
    box(root,steel,.8,.24,.8,x,.12,z,.045)
    box(root,yellow,.44,5.3,.46,x,2.77,z,.04)
    box(root,'#966018',.25,4.16,.033,x,3.3,z+.235)
    for(let i=0;i<4;i++)box(root,dark,.46,.17,.48,x,.45+i*.33,z,.018)
    beam(root,yellow,[x,4.34,z],[x*.86,5.36,z],.18,.37,.025)
  }
  box(root,'#bc8321',16.84,.49,.59,0,5.44,z,.055)
  for(const y of [5.14,5.74])box(root,yellow,17,.13,.76,0,y,z,.025)
  for(let i=-8;i<=8;i++)box(root,yellow,.064,.49,.07,i,5.44,z+.32)
  for(const x of [-6.83,6.83]){
    box(root,dark,2,.39,.07,x,5.45,z+.365,.012)
    for(let i=0;i<6;i++)box(root,yellow,.14,.385,.01,x-.78+i*.31,5.45,z+.41).rotation.z=-.42
  }
  const carriage=moving(group(root,0,0,z))
  box(carriage,steel,1.58,.86,1.09,0,5.47,0,.1)
  box(carriage,yellow,1.18,.63,.24,0,5.49,.53,.06)
  label(carriage,'5 т',.75,.46,0,5.49,.655,dark,yellow)
  for(const x of [-.61,.61]){
    cyl(carriage,dark,.16,.16,.18,x,5.09,.49).rotation.x=Math.PI/2
    cyl(carriage,silver,.07,.07,.205,x,5.09,.49).rotation.x=Math.PI/2
  }
  box(carriage,glow('#ff9826'),.23,.19,.23,0,5.97,0,.05)
  const lines=[-.23,.23].map(x=>moving(cyl(carriage,dark,.03,.03,1,x,4,0,8)))
  const load=moving(group(carriage))
  box(load,orange,.67,.4,.42,0,0,0,.095)
  cyl(load,steel,.135,.135,.47,0,0,0).rotation.x=Math.PI/2
  cyl(load,silver,.064,.064,.49,0,0,0).rotation.x=Math.PI/2
  const eye=new T.Mesh(new T.TorusGeometry(.144,.049,8,18),kit.mat(dark))
  load.add(eye);eye.position.y=-.26
  for(const sign of [-1,1]){
    for(const side of [-1,1])beam(load,dark,[0,-.34,0],[1.08*sign,-1.13,side*.4],.036)
    box(load,yellow,.126,.52,1,1.08*sign,-1.35,0,.025)
  }
  // Slung pair of steel channels, behind the truck.
  for(const side of [-1,1]){
    box(load,'#4e555b',2.93,.36,.25,0,-1.37,side*.24,.025)
    for(const h of [-1.57,-1.17])box(load,silver,3,.07,.43,0,h,side*.24,.024)
  }
  const patch=shadow(carriage,4.3,1.78,0,0,.8)
  return t=>{
    const f=t%18
    carriage.position.x=4.2*(1-2*smooth((f-1.6)/5.8)+2*smooth((f-10.6)/5.8))
    const y=3.68-1.5*(1-smooth(Math.abs(f-9)/1.8))-.88*(1-smooth(Math.min(f,18-f)/1.8))
    load.position.y=y
    for(const line of lines){line.position.y=(5.18+y)/2;line.scale.y=5.18-y}
    patch.material.opacity=1-y*.15
  }
}

function buildWelder(root,kit){
  const {box,group,ball,cyl,glow,beam,shadow}=kit
  const baseX=5.93,baseY=1.1,z=1.41
  shadow(root,3.4,2.46,baseX,z,.96)
  box(root,steel,1.83,.21,1.52,baseX,.13,z,.096)
  cyl(root,orange,.56,.67,.52,baseX,.48,z,24)
  cyl(root,dark,.55,.55,.15,baseX,.8,z,24)
  box(root,orange,.76,.55,.72,baseX,.99,z,.095)
  function bearing(parent,x,size){
    for(const [color,r,d] of [[dark,1,1.85],[orange,.83,2.05],[steel,.56,2.17],[ice,.26,2.24]])
      cyl(parent,color,size*r,size*r,size*d,x,0,0,20).rotation.x=Math.PI/2
  }
  function link(length,w){
    const g=moving(group(root))
    box(g,orange,length,w,w*.96,length/2,0,0,.09)
    box(g,'#ffb424',length-.47,.09,.04,length/2,.095,w*.48,.016)
    box(g,dark,length*.43,.14,.037,length/2,-.057,w*.48,.027)
    for(const h of [-1,1])box(g,steel,length*.84,.055,.072,length/2,h*w*.5,-.06,.02)
    bearing(g,0,w*.68)
    return g
  }
  const upper=link(1.71,.56),lower=link(1.59,.48)
  const tool=moving(group(root))
  bearing(tool,0,.24)
  beam(tool,steel,[0,0,0],[-.25,-.32,-.105],.19,.18,.03)
  beam(tool,silver,[-.25,-.32,-.105],[-.36,-.49,-.173],.1)
  const arc=moving(group(root))
  const flash=ball(arc,glow('#f4ffff'),.103,.1,.093,0,0,0)
  const light=new T.PointLight(0x71dcff,4.1,2.73);arc.add(light);light.position.set(0,.15,.13)
  const sparks=[]
  for(let i=0;i<22;i++){
    const fleck=box(arc,glow(i%3?'#ffc132':'#fffbab'),.029,.13,.027,0,0,0)
    fleck.castShadow=false
    sparks.push(fleck)
  }
  return t=>{
    const f=t%6,s=1-smooth((f-3.72)/.6)+smooth((f-5.3)/.7)
    const x=2.83+1.16*smooth(f/4)-1.16*smooth((f-4.18)/1.5)
    const wx=x+.38, wy=1.927+.58*(1-s)
    // Two-link inverse kinematics keep the torch on the outside seam.
    const dx=wx-baseX,dy=wy-baseY,d=Math.hypot(dx,dy)
    const a=(1.71**2-1.59**2+d*d)/(2*d),h=Math.sqrt(Math.max(0,1.71**2-a*a))
    const ex=baseX+(dx*a+dy*h)/d,ey=baseY+(dy*a-dx*h)/d
    upper.position.set(baseX,baseY,z);upper.rotation.z=Math.atan2(ey-baseY,ex-baseX)
    lower.position.set(ex,ey,z);lower.rotation.z=Math.atan2(wy-ey,wx-ex)
    tool.position.set(wx,wy,z)
    arc.position.set(x,1.413,1.23)
    arc.visible=f<3.86
    flash.scale.setScalar(.095+.024*Math.sin(t*7))
    light.intensity=3.6+.75*Math.sin(t*7)
    sparks.forEach((p,i)=>{
      const age=((t*1.72+i*.618)%1)*.52
      const vx=Math.sin(i*26.44)*2.1,vy=1.3+(i*3.4%2.1)
      p.position.set(vx*age,vy*age-6.2*age**2,(.46+Math.cos(i*33)**2*2)*age)
      p.scale.y=1-age*1.77;p.rotation.z=Math.atan2(vy-12.4*age,vx)-Math.PI/2
    })
  }
}


function buildPlatforms(root,kit){
  const forklift=moving(kit.group(root,0,.013,4.35))
  kit.shadow(forklift,4.7,1.94,-.44,0,.96)
  kit.shadow(root,1.56,1.21,-6.1,1.1,.98)
  const sample=kit.group(root)
  fleetPosition(root,kit,'platforms',sample,-.36,0,0,Math.PI/2,1.42,true)
  const animations=[buildForeman(kit.group(root,-6.1,0,1.1),kit),buildShop(root,kit),buildTruck(sample,kit),buildWelder(root,kit),buildHoist(root,kit),buildForklift(forklift,kit)]
  const views={
    all:[0,2.45,0,-.335,.46,22.58,14.4],
    truck:[-1.42,1.44,.05,-.65,.32,11.8,6.6],
    weld:[4.45,1.6,1.27,-.19,.56,7.3,4.54],
    crane:[0,3.54,-2.61,-.12,.155,15.2,6.85],
    lift:[-.47,1.24,4.38,-.54,.29,6.68,4.26]
  }
  return {views,animate(clock){
    const cycle=clock%18
    forklift.position.x=5.5-10*smooth(cycle/7)+10*smooth((cycle-9)/7)
    for(const animate of animations)animate(clock)
    views.lift[0]=forklift.position.x-.47
  }}
}

const workcells={site:buildSite,welding:buildWelding,platforms:buildPlatforms,paint:buildPaint,pneuma:buildPneuma,
  resale:buildResale,towing:buildTowing,electrics:buildElectrics,fleet:buildFleetGallery}

function disposeModel(node){
  const resources=new Set()
  node.traverse(o=>{
    for(const item of [o.geometry,o.material?.map,o.material,o.shadow])if(item)resources.add(item)
  })
  for(const item of resources)item.dispose()
  node.removeFromParent()
}

// Only occupancy codes enter the model. The simulation clock is local,
// independent of the CRM sync timer, and stops when the section is hidden.
window.createProductionScene=function(canvas,{onLoss,onSelect,onProject,direction='platforms'}={}){
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,100)
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
  let renderer
  if(gl){
    renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true})
    renderer.setClearColor(0x000000,0)
    renderer.shadowMap.enabled=true
    renderer.shadowMap.type=T.PCFShadowMap
    scene.environment=studioWindows()
    scene.environmentIntensity=.58
    const key=new T.DirectionalLight('#fff1dd',2.03)
    key.position.set(-4.2,12.5,5.85);key.castShadow=true
    Object.assign(key.shadow.camera,{left:-12,right:12,bottom:-11,top:11,near:.5,far:36})
    key.shadow.mapSize.set(2048,2048);key.shadow.normalBias=.014;key.shadow.bias=-.00015;key.shadow.radius=3.7
    const rim=new T.DirectionalLight('#c3e1ff',.85);rim.position.set(6,7,-4)
    scene.add(new T.HemisphereLight('#fff6ed','#aea7a2',1.52),key,rim)
  }
  let root,model,current,views,anchors=[],sides=[]
  let occupancy=[0,0,0,0],waiting=0,vehicles=[],departments={},currentKit
  const projected=new T.Vector3()
  function refreshGeometry(){
    if(!currentKit.changed)return
    if(!gl){
      renderer=makeSoftwareRenderer(canvas,root)
      renderWidth=renderHeight=0
    }
    currentKit.changed=false
  }
  function setOccupancy(posts,count,models=[],areas={}){
    vehicles=models.slice(0,4+parkingCapacity)
    departments={...areas}
    occupancy=posts.slice(0,4)
    waiting=Math.min(count,parkingCapacity)
    model.setOccupancy?.(occupancy,waiting,vehicles)
    for(const [id,select] of currentKit.positions)select(departments[id])
    refreshGeometry()
    request()
  }
  // Geometry lookups never carry CRM identifiers. Ignore the lifted chassis
  // so that the post underneath it is still a valid drop target.
  let held=null,proxy=null
  const caster=new T.Raycaster(),ndc=new T.Vector2(),world=new T.Vector3()
  function pointerCoords(x,y){
    const rect=canvas.getBoundingClientRect()
    ndc.set((x-rect.left)*2/rect.width-1,1-(y-rect.top)*2/rect.height)
    return Math.max(Math.abs(ndc.x),Math.abs(ndc.y))<=1
  }
  function hitAt(x,y){
    if(!canRun()||!pointerCoords(x,y)||!['site','welding'].includes(current))return null
    caster.setFromCamera(ndc,camera)
    const surfaces=[]
    function collect(node){
      if(!node.visible||node===held?.node)return
      if(node.isMesh&&!node.material.transparent)surfaces.push(node)
      for(const child of node.children)collect(child)
    }
    collect(root)
    const [hit]=caster.intersectObjects(surfaces,false)
    if(!hit)return null
    let spot,station,vehicle=false
    for(let node=hit.object;node;node=node.parent){
      spot??=node.userData.spot
      station??=node.userData.station
      if(node.userData.vehicle)vehicle=true
    }
    return {spot:spot||station,station,vehicle}
  }
  function releaseVehicle(){
    if(!held)return
    held.node.position.copy(held.position)
    held.node.visible=held.visible
    held=null
    request()
  }
  function carryVehicle(spot,x,y,code=0){
    if(!proxy||!canRun())return
    if(!pointerCoords(x,y)){releaseVehicle();return}
    if(!held){
      let node=proxy
      if(spot)root.traverseVisible(candidate=>{
        if(candidate.userData.vehicle&&candidate.userData.spot===spot)node=candidate
      })
      if(node===proxy){
        proxy.userData.setModel(code)
        refreshGeometry()
      }
      held={node,position:node.position.clone(),visible:node.visible}
      node.visible=true
    }
    // Place the model in front of the hall in this orthographic view.
    world.set(ndc.x,ndc.y,-.71).unproject(camera)
    held.node.position.copy(held.node.parent.worldToLocal(world))
    request()
  }
  // Keep the WebGL context, lights and controls. Only the selected diorama is
  // retained. The CPU renderer's depth cache belongs to the current model.
  function setDirection(id){
    if(!Object.hasOwn(workcells,id)||id===current)return false
    releaseVehicle()
    const nextRoot=new T.Group(),kit=makeKit(id==='site')
    Object.assign(kit,{vehicles:new Map(),positions:new Map(),webgl:!!gl})
    const next=workcells[id](nextRoot,kit)
    proxy=null
    if(next.anchors){
      // A movable truck represents orders from the list and animated workshops.
      proxy=moving(kit.group(nextRoot))
      buildFleetChassis(proxy,kit)
      proxy.rotation.y=2.49
      proxy.scale.setScalar(id==='site'?.51:.85)
      proxy.visible=false
    }
    next.setOccupancy?.(occupancy,waiting,vehicles)
    for(const [area,select] of kit.positions)select(departments[area])
    currentKit=kit;kit.changed=false
    anchors=Object.entries(next.anchors||{}).map(([id,point])=>[id,new T.Vector3(...point)])
    sides=[]
    nextRoot.traverse(node=>{if(node.userData.cutaway)sides.push(node)})
    if(gl)batch(nextRoot)
    else renderer=makeSoftwareRenderer(canvas,nextRoot)
    if(root)disposeModel(root)
    root=nextRoot;scene.add(root)
    current=id;model=next;views=next.views;view='all'
    settings=[...views.all];start=null;transition=angle=tilt=0
    zoom=1;clock=1.6
    renderWidth=renderHeight=0
    sync()
    return true
  }
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)')
  let playing=!motion.matches,active=false,inView=true,lost=false,disposed=false,speed=1
  let view,settings,start,transition=0
  let angle=0,tilt=0,zoom=1,clock=1.6,last=0,frame=0,width=0,height=0,quality=1
  let slowFrames=0,requiredWidth=0,requiredHeight=0,renderWidth=0,renderHeight=0
  const canRun=()=>active&&inView&&!document.hidden&&!lost&&!disposed
  function resize(){
    width=canvas.clientWidth;height=canvas.clientHeight
    if(!width||!height)return
    const ratio=Math.min(Math.max(window.devicePixelRatio||1,gl?1.33:1),gl?1.9:1.15,Math.sqrt(2120000/(width*height)))*quality
    requiredWidth=Math.max(1,Math.round(width*ratio))
    requiredHeight=Math.max(1,Math.round(height*ratio))
    request()
  }
  function cameraTarget(){
    const target=[...views[view]]
    if(view==='all' && height>width*1.23){
      // Keep parking rows horizontal in portrait mode, too.
      if(current==='site'||current==='welding'){target[3]=0;target[4]=.8}
      else{target[3]=-.92;target[4]=.86;target[5]=22.9}
    }
    return target
  }
  function draw(dt){
    // Changing canvas dimensions clears it. Resize only at the next paint.
    if(renderWidth!==requiredWidth||renderHeight!==requiredHeight){
      renderWidth=requiredWidth;renderHeight=requiredHeight
      renderer.setSize(renderWidth,renderHeight,false)
    }
    model.animate(clock)
    const target=cameraTarget()
    if(transition>0){
      transition=Math.max(0,transition-dt/.65)
      settings=target.map((n,i)=>n+(start[i]-n)*smooth(transition))
    }else settings=target
    const [x,y,z,az,el,span,minHeight]=settings
    const campus=current==='site',yawLimit=campus?1.52:1.34,pitchLimit=campus||current==='welding'?1.5:1.15
    const yaw=clamp(az+angle,-yawLimit,yawLimit),pitch=clamp(el+tilt,.105,pitchLimit)
    for(const side of sides)side.visible=side.userData.cutaway*yaw<(view==='all'&&!['welding','towing'].includes(current)?.51:.045)
    const aspect=width/height
    let fit=view==='all'&&!campus?Math.max(minHeight,6.7+Math.sin(pitch)*10.35+Math.abs(Math.sin(yaw))*5.45):minHeight
    let fitWidth=span
    if((campus||current==='welding')&&(view==='all'||view==='top')){
      // Project the shop and both rows of parking onto the camera axes.
      const [w,d,h]=campus?[21.04,21.12,2.58]:[18.65,18.47,6.32]
      const c=Math.cos(yaw),s=Math.abs(Math.sin(yaw))
      fitWidth=Math.max(span,w*c+d*s)
      fit=Math.max(fit,(d*c+w*s)*Math.sin(pitch)+h*Math.cos(pitch))
    }
    const half=Math.max(fitWidth/aspect,fit)*.5/zoom
    Object.assign(camera,{left:-half*aspect,right:half*aspect,top:half,bottom:-half})
    camera.position.set(x+32*Math.sin(yaw)*Math.cos(pitch),y+32*Math.sin(pitch),z+32*Math.cos(yaw)*Math.cos(pitch))
    camera.lookAt(x,y,z);camera.updateProjectionMatrix()
    renderer.render(scene,camera)
    if(onProject)for(const [id,point] of anchors){
      projected.copy(point).project(camera)
      onProject(id,(1+projected.x)*width/2,(1-projected.y)*height/2,width,height)
    }
  }
  function request(){
    if(!frame&&canRun()&&width&&height)frame=requestAnimationFrame(tick)
  }
  function tick(now){
    frame=0
    if(!canRun()||!width||!height)return
    if(last && now-last<(gl?30:64) && (playing||transition)){request();return}
    const dt=last?Math.min(.15,(now-last)/1000):0
    if(gl&&dt>.07&&quality>.64&&++slowFrames>15){
      quality=Math.max(.64,quality*.8);slowFrames=0;resize()
    }
    last=now
    if(playing)clock+=dt*speed
    draw(dt)
    if(playing||transition)request()
    else last=0
  }
  function sync(){
    if(frame)cancelAnimationFrame(frame)
    frame=last=0
    if(canRun())resize()
  }
  function select(name){
    if(!Object.hasOwn(views,name))return
    start=[...settings];start[3]+=angle;start[4]+=tilt
    transition=motion.matches?0:1
    view=name;angle=tilt=0;zoom=1;request()
  }
  function rotate(dx,dy){
    const yawLimit=current==='site'?1.52:1.34,pitchLimit=current==='site'||current==='welding'?1.5:1.14
    const [,,,yaw,pitch]=cameraTarget()
    angle=clamp(clamp(yaw+angle,-yawLimit,yawLimit)+dx,-yawLimit,yawLimit)-yaw
    tilt=clamp(clamp(pitch+tilt,.11,pitchLimit)+dy,.11,pitchLimit)-pitch;request()
  }
  function magnify(ratio){zoom=clamp(zoom*ratio,.77,2.75);request()}
  if(!setDirection(direction))setDirection('platforms')
  const events=new AbortController(),listen=(target,name,fn,opts={})=>target.addEventListener(name,fn,{...opts,signal:events.signal})
  let drag
  listen(canvas,'pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return
    drag={x:e.clientX,y:e.clientY,originX:e.clientX,originY:e.clientY,moved:false}
    canvas.setPointerCapture(e.pointerId)
  })
  listen(canvas,'pointermove',e=>{
    if(!drag||!e.isPrimary)return
    if(!drag.moved && Math.hypot(drag.originX-e.clientX,drag.originY-e.clientY)<6)return
    drag.moved=true
    rotate((drag.x-e.clientX)*2.9/width,(e.clientY-drag.y)*1.9/height)
    drag.x=e.clientX;drag.y=e.clientY
  })
  listen(canvas,'pointerup',e=>{
    if(!drag||!e.isPrimary)return
    const tap=!drag.moved&&Math.hypot(drag.originX-e.clientX,drag.originY-e.clientY)<6
    drag=null
    if(!tap||!model.pick||!onSelect||!canRun())return
    const rect=canvas.getBoundingClientRect()
    const hit=model.pick(camera,new T.Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height))
    if(hit)onSelect(hit)
  })
  listen(canvas,'lostpointercapture',()=>drag=null)
  listen(canvas,'keydown',e=>{
    const action={ArrowLeft:()=>rotate(-.12,0),ArrowRight:()=>rotate(.12,0),ArrowUp:()=>rotate(0,.1),ArrowDown:()=>rotate(0,-.1),
      '+':()=>magnify(1.17),'=':()=>magnify(1.17),'-':()=>magnify(1/1.17),Home:()=>select(view)}
    if(Object.hasOwn(action,e.key)){e.preventDefault();action[e.key]()}
  })
  listen(document,'visibilitychange',sync)
  listen(canvas,'webglcontextlost',event=>{event.preventDefault();lost=true;sync();onLoss?.(true)})
  listen(canvas,'webglcontextrestored',()=>{lost=false;sync();onLoss?.(false)})
  const sizeObserver=new ResizeObserver(resize);sizeObserver.observe(canvas)
  const visibility=new IntersectionObserver(entries=>{
    inView=entries[entries.length-1].isIntersecting;sync()
  })
  visibility.observe(canvas)
  return {
    active(value){active=value;sync()},
    setPlaying(value){playing=value;sync()},
    setSpeed(value){speed=value},
    select,magnify,rotate,setDirection,setOccupancy,hitAt,carryVehicle,releaseVehicle,
    get direction(){return current},
    get cameras(){return Object.keys(views)},
    get playing(){return playing},
    get simplified(){return !gl},
    dispose(){
      disposed=true;sync();sizeObserver.disconnect();visibility.disconnect();events.abort()
      scene.environment?.dispose()
      disposeModel(scene)
      renderer.dispose?.()
    }
  }
}

// Orthographic fallback. Cache the static workshop and depth-test only the
// moving parts until the user changes the camera. No GPU or network is needed.
function makeSoftwareRenderer(canvas,root){
  const ctx=canvas.getContext('2d')
  const view=new T.Matrix4(),last=new T.Matrix4(),matrix=new T.Matrix4()
  const sun=new T.Vector3(-.44,.85,.39).normalize(),light=new T.Vector3(),normal=new T.Matrix3()
  const still=[],moving=[],textures=new Map(),geometryCache=new Map(),tmp=new T.Vector3()
  let w,h,image,rgba,depth,base,baseZ,stale=true
  function visit(o,animated){
    animated=animated||o.userData.moving
    if(o.isMesh){
      const g=o.geometry,mat=o.material
      if(!geometryCache.has(g))geometryCache.set(g,prepare(g))
      const {src,faces}=geometryCache.get(g)
      const map=mat.map?.image
      if(map&&!textures.has(map))textures.set(map,map.getContext('2d').getImageData(0,0,map.width,map.height).data)
      ;(animated?moving:still).push({o,src,faces,xy:new Float32Array(src.length),hex:mat.color.getHex()})
    }
    for(const child of o.children)visit(child,animated)
  }
  function prepare(g){
    // Replace bevelled boxes with their six principal faces.
    let geo=g
    if(g.type==='BoxGeometry'&&g.attributes.position.count>24){
      g.computeBoundingBox();g.boundingBox.getSize(tmp)
      geo=new T.BoxGeometry(tmp.x,tmp.y,tmp.z)
    }
    const p=geo.attributes.position,src=p.array,idx=geo.index?.array
    const faces=[],a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
    for(let i=0;i<(idx?idx.length:p.count);i+=3){
      const j=idx?idx[i]:i,k=idx?idx[i+1]:i+1,l=idx?idx[i+2]:i+2
      a.fromBufferAttribute(p,j);b.fromBufferAttribute(p,k);c.fromBufferAttribute(p,l)
      b.sub(a).cross(c.sub(a)).normalize()
      faces.push({i:j*3,j:k*3,k:l*3,n:b.clone()})
    }
    return {src,faces}
  }
  visit(root,false)
  geometryCache.clear()
  function draw({o,src,faces,xy,hex}){
    for(let item=o;item;item=item.parent)if(!item.visible)return
    const m=matrix.multiplyMatrices(view,o.matrixWorld).elements,mat=o.material,map=mat.map?.image
    for(let i=0;i<src.length;i+=3){
      const x=src[i],y=src[i+1],z=src[i+2]
      xy[i]=(m[0]*x+m[4]*y+m[8]*z+m[12]+1)*w*.5
      xy[i+1]=(1-m[1]*x-m[5]*y-m[9]*z-m[13])*h*.5
      xy[i+2]=m[2]*x+m[6]*y+m[10]*z+m[14]
    }
    // Canvas labels and soft contact shadows are ordinary affine planes.
    if(mat.userData.chassis)hex=mat.color.getHex()
    if(map&&src.length===12){
      const ux=xy[3]-xy[0],uy=xy[4]-xy[1],vx=xy[6]-xy[0],vy=xy[7]-xy[1],det=ux*vy-uy*vx
      if(det<.1)return
      const data=textures.get(map),mw=map.width,mh=map.height
      const x0=Math.max(0,Math.floor(Math.min(xy[0],xy[3],xy[6],xy[9]))),x1=Math.min(w,Math.ceil(Math.max(xy[0],xy[3],xy[6],xy[9])))
      const y0=Math.max(0,Math.floor(Math.min(xy[1],xy[4],xy[7],xy[10]))),y1=Math.min(h,Math.ceil(Math.max(xy[1],xy[4],xy[7],xy[10])))
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const dx=x+.5-xy[0],dy=y+.5-xy[1],u=(dx*vy-dy*vx)/det,v=(dy*ux-dx*uy)/det
        if(u<0||u>=1||v<0||v>=1)continue
        const at=x+y*w,z=xy[2]+(xy[5]-xy[2])*u+(xy[8]-xy[2])*v
        if(depth[at]<=z)continue
        const offset=((v*mh|0)*mw+(u*mw|0))*4,alpha=data[offset+3]*mat.opacity/255
        if(alpha>.99)depth[at]=z
        for(let i=0;i<3;i++)image.data[4*at+i]=image.data[4*at+i]*(1-alpha)+data[offset+i]*alpha
      }
      return
    }
    light.copy(sun).applyMatrix3(normal.getNormalMatrix(o.matrixWorld).transpose()).normalize()
    const glow=mat.emissive?.getHex()?mat.emissiveIntensity*.23:0
    for(const f of faces){
      let {i,j,k}=f
      const ax=xy[i],ay=xy[i+1],az=xy[i+2],bx=xy[j]-ax,by=xy[j+1]-ay,cx=xy[k]-ax,cy=xy[k+1]-ay
      const area=bx*cy-cx*by
      if(area>=-.03)continue
      const dzdx=((xy[j+2]-az)*cy-(xy[k+2]-az)*by)/area
      const dzdy=((xy[k+2]-az)*bx-(xy[j+2]-az)*cx)/area
      const intensity=mat.isMeshBasicMaterial?1:.67+Math.max(0,f.n.dot(light))*.48+glow
      const r=Math.min(255,(hex>>16)*intensity),g=Math.min(255,(hex>>8&255)*intensity),b=Math.min(255,(hex&255)*intensity)
      const pixel=0xff000000|b<<16|g<<8|r
      const uv=map&&o.geometry.attributes.uv,texture=map&&textures.get(map)
      let ux,uy,vx,vy,u0,v0
      if(uv){
        const du=uv.getX(j/3)-uv.getX(i/3),eu=uv.getX(k/3)-uv.getX(i/3)
        const dv=uv.getY(i/3)-uv.getY(j/3),ev=uv.getY(i/3)-uv.getY(k/3)
        ux=(du*cy-eu*by)*map.width/area;uy=(eu*bx-du*cx)*map.width/area
        vx=(dv*cy-ev*by)*map.height/area;vy=(ev*bx-dv*cx)*map.height/area
        u0=uv.getX(i/3)*map.width;v0=(1-uv.getY(i/3))*map.height
      }
      // Walk the long edge and the two short edges at pixel centres.
      if(xy[i+1]>xy[j+1]){const n=i;i=j;j=n}
      if(xy[i+1]>xy[k+1]){const n=i;i=k;k=n}
      if(xy[j+1]>xy[k+1]){const n=j;j=k;k=n}
      const top=xy[i+1],mid=xy[j+1],bottom=xy[k+1]
      const slope=(xy[k]-xy[i])/(bottom-top),first=(xy[j]-xy[i])/(mid-top),second=(xy[k]-xy[j])/(bottom-mid)
      const end=Math.min(h,Math.ceil(bottom-.5))
      for(let y=Math.max(0,Math.ceil(top-.5));y<end;y++){
        const dy=y+.5,l=xy[i]+(dy-top)*slope,r=dy<mid?xy[i]+(dy-top)*first:xy[j]+(dy-mid)*second
        const start=Math.max(0,Math.ceil(Math.min(l,r)-.5)),stop=Math.min(w,Math.ceil(Math.max(l,r)-.5))
        let z=az+(start+.5-ax)*dzdx+(dy-ay)*dzdy
        for(let p=y*w+start,to=y*w+stop;p<to;p++,z+=dzdx){
          if(z>=depth[p]||z< -1)continue
          depth[p]=z
          if(!uv){rgba[p]=pixel;continue}
          const dx=p%w+.5-ax
          const u=clamp(Math.floor(u0+ux*dx+uy*(dy-ay)),0,map.width-1)
          const v=clamp(Math.floor(v0+vx*dx+vy*(dy-ay)),0,map.height-1)
          const t=4*(u+v*map.width)
          image.data[4*p]=texture[t]*intensity
          image.data[4*p+1]=texture[t+1]*intensity
          image.data[4*p+2]=texture[t+2]*intensity
          image.data[4*p+3]=255
        }
      }
    }
  }
  return {
    setSize(width,height){
      const scale=Math.min(1,Math.sqrt(650000/(width*height)))
      canvas.width=w=Math.max(1,Math.round(width*scale))
      canvas.height=h=Math.max(1,Math.round(height*scale))
      image=ctx.createImageData(w,h);rgba=new Uint32Array(image.data.buffer)
      depth=new Float32Array(w*h);baseZ=new Float32Array(w*h);base=new Uint32Array(w*h)
      stale=true
    },
    render(scene,camera){
      camera.updateMatrixWorld();root.updateWorldMatrix(true,true)
      view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      if(stale||!last.equals(view)){
        const c=scene.background?.isColor?scene.background.getHex():null
        rgba.fill(c==null?0:0xff000000|(c&255)<<16|(c&65280)|c>>16)
        depth.fill(1);still.forEach(draw)
        base.set(rgba);baseZ.set(depth);last.copy(view);stale=false
      }else{rgba.set(base);depth.set(baseZ)}
      moving.forEach(draw)
      ctx.putImageData(image,0,0)
    }
  }
}
function buildForeman(parent,kit){
  const {T,group,box,cyl,ball,label,shadow}=kit
  const ink='#142f45',cloth='#286a94',dark='#204d70',boot='#223440'
  const amber='#ffbb1b',rim='#ffdb51',orange='#ff701f',reflector='#fff2c4'
  const skin='#dc9667',hair='#603e32',glass='#277ba1',shine='#c7f7ff',mint='#21bcaa'
  const moving=(p,x,y,z)=>{
    const g=group(p,x,y,z)
    g.userData.moving=true
    return g
  }
  const link=(p,c,r,a,b,n=10)=>{
    const from=new T.Vector3(...a),d=new T.Vector3(...b).sub(from)
    const m=from.addScaledVector(d,.5)
    const mesh=cyl(p,c,r,r,d.length(),m.x,m.y,m.z,n)
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),d.normalize())
  }
  const body=group(parent)
  body.rotation.y=-.74
  shadow(body,1.08,1.19,.06,0,.66)

  // Steel-capped boots, turned out slightly, and reflective trouser cuffs.
  for(const s of [-1,1]){
    const leg=group(body,-.024*s,0,.133*s)
    leg.rotation.y=-.102*s
    box(leg,boot,.321,.069,.192,.042,.0345,0,.024)
    box(leg,ink,.303,.132,.188,.041,.105,0,.05)
    box(leg,'#436375',.105,.075,.19,.146,.094,0,.024)
    cyl(leg,boot,.102,.107,.099,-.003,.17,0,10)
    cyl(leg,cloth,.108,.102,.237,0,.315,0,12)
    cyl(leg,reflector,.107,.107,.037,0,.271,0,12)
    ball(leg,dark,.11,.105,.109,0,.433,0)
    box(leg,ink,.071,.149,.153,.079,.428,0,.029)
    link(leg,cloth,.116,[0,.458,0],[-.021,.739,-.019*s],12)
    box(leg,dark,.16,.154,.064,-.018,.607,.085*s,.018)
    box(leg,cloth,.165,.045,.072,-.018,.663,.092*s,.009)
  }
  box(body,dark,.307,.19,.443,-.006,.751,0,.07)
  box(body,ink,.357,.085,.455,0,.804,0,.032)
  box(body,'#bed2d9',.035,.068,.103,.18,.806,0,.009)
  box(body,boot,.159,.16,.085,-.075,.767,.243,.017)
  box(body,amber,.049,.043,.018,-.073,.789,.292)
  // Tailored jacket and high-visibility vest.
  box(body,orange,.35,.433,.445,-.002,1.063,0,.065)
  box(body,reflector,.356,.066,.451,-.002,.96,0,.029)
  box(body,ink,.026,.419,.03,.175,1.061,0,.009)
  for(const s of [-1,1]){
    box(body,reflector,.022,.251,.055,.167,1.107,.127*s,.008)
    box(body,reflector,.022,.264,.055,-.169,1.107,.127*s,.008)
    box(body,reflector,.344,.046,.054,0,1.237,.127*s,.013)
  }
  cyl(body,dark,.162,.178,.109,.002,1.291,0,12)
  cyl(body,skin,.093,.092,.147,.009,1.354,0,12)
  for(const s of [-1,1]){
    ball(body,cloth,.113,.11,.102,.014,1.219,.239*s)
    link(body,cloth,.089,[.016,1.221,.243*s],[.166,1.006,.31*s])
    link(body,reflector,.098,[.093,1.113,.277*s],[.117,1.08,.285*s])
    ball(body,dark,.086,.084,.085,.166,1.006,.31*s)
  }
  label(body,'СТС',.133,.059,.02,1.22,.344,rim,ink)

  // Left hand supports a tablet with a short illustrated checklist.
  link(body,cloth,.069,[.166,1.006,-.31],[.353,1.027,-.179])
  ball(body,ink,.079,.065,.078,.379,1.039,-.159)
  const pad=group(body,.452,1.138,-.031)
  pad.rotation.z=.615
  box(pad,ink,.308,.045,.404,0,0,0,.019)
  box(pad,'#e1f3f5',.263,.008,.358,0,.025,0,.004)
  box(pad,dark,.048,.008,.353,.107,.031,0)
  box(pad,mint,.033,.007,.084,.106,.037,-.102)
  for(let i=0;i<3;i++){
    const x=.044-i*.063
    box(pad,i<2?mint:amber,.037,.006,.04,x,.032,-.122)
    box(pad,glass,.018,.006,.192-i*.04,x,.032,.015-i*.02)
  }
  ball(pad,ink,.042,.044,.036,-.074,.003,-.2)

  // The right hand pivots about the elbow, touching the glass with one finger.
  const arm=moving(body,.166,1.006,.31)
  link(arm,cloth,.067,[0,0,0],[.102,.14,-.095])
  link(arm,orange,.07,[.074,.102,-.069],[.099,.137,-.092])
  ball(arm,ink,.059,.068,.057,.123,.16,-.122)
  link(arm,ink,.023,[.142,.185,-.133],[.232,.177,-.196],8)
  ball(arm,ink,.024,.024,.024,.232,.177,-.196)

  // Clear helmet silhouette, reinforced brim, safety glasses and ear guards.
  const head=moving(body,.018,1.546,0)
  ball(head,skin,.18,.193,.181,0,0,0)
  ball(head,hair,.121,.16,.186,-.087,.015,0)
  ball(head,skin,.04,.034,.032,.174,-.027,0)
  for(const s of [-1,1]){
    const specs=group(head,.159,.024,.092*s)
    specs.rotation.y=-.4*s
    box(specs,ink,.044,.104,.179,0,0,0,.022)
    box(specs,glass,.033,.076,.148,.014,.002,0,.015)
    box(specs,shine,.007,.017,.058,.032,.015,.022*s).rotation.x=.74
    link(head,ink,.015,[.122,.027,.161*s],[-.032,.023,.184*s],8)
    ball(head,ink,.063,.078,.043,-.021,-.015,.187*s)
    ball(head,amber,.045,.058,.025,-.021,-.018,.216*s)
  }
  box(head,ink,.032,.034,.053,.18,.028,0,.009)
  link(head,hair,.01,[.157,-.083,-.03],[.157,-.083,.035],6)
  link(head,hair,.01,[.157,-.083,.035],[.157,-.069,.065],6)
  ball(head,amber,.22,.172,.222,0,.116,0)
  ball(head,rim,.187,.089,.045,-.012,.219,0)
  cyl(head,rim,.224,.244,.041,.014,.112,0,16)
  ball(head,amber,.179,.023,.218,.101,.099,0)
  box(head,ink,.065,.043,.022,-.063,.107,.229,.007)
  const cycle=Math.PI*2/18
  return t=>{
    const f=t*cycle
    const glance=Math.pow((1-Math.cos(2*f))*.5,5)
    head.rotation.y=-.045+.09*Math.sin(5*f)+.32*glance
    head.rotation.z=-.40+.038*Math.sin(6*f)+.392*glance
    arm.rotation.z=.103-.19*Math.pow((1+Math.cos(11*f))*.5,4)*(1-glance)
    arm.rotation.y=.097*Math.sin(4*f)
  }
}
