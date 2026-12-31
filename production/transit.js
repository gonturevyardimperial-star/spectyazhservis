// Local forward is −X. Each wheel turns by travelled distance / rolling radius.
function buildTransit(parent,kit){
  const {T,box,mesh,cyl,group,label,glow}=kit
  const navy='#102a43',amber='#ffb81d',apricot='#fb8010',sand='#ffdb59',glass='#367396',chrome='#e1eced'
  const lamps=glow('#fff7cb'),wheels=[],radius=.372
  const b=(...a)=>box(parent,...a)
  // Eight-point cross sections keep the bevels and sloped screen inexpensive.
  function body(color,...rings){
    const vertices=[],indices=[]
    for(const [y,l,r,w,d] of rings){
      const offset=vertices.length/3
      for(const [x,z] of [[r,w-d],[r-d,w],[l+d,w],[l,w-d],[l,d-w],[l+d,-w],[r-d,-w],[r,d-w]])vertices.push(x,y,z)
      if(offset)for(let k=0;k<8;k++){
        const a=offset+k,n=offset+(k+1)%8
        indices.push(a-8,a,n,n,n-8,a-8)
      }
    }
    const last=vertices.length/3-8
    for(let i=1;i<7;i++)indices.push(0,i,i+1,last,last+i+1,last+i)
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    g.setIndex(indices)
    const flat=g.toNonIndexed()
    g.dispose();flat.computeVertexNormals()
    mesh(parent,flat,color,0,0,0)
  }
  b(navy,4.23,.33,1.39,0,.423,0)
  body(apricot,[.336,-2.158,2.185,.811,.136],[.456,-2.233,2.252,.887,.148],[.832,-2.225,2.252,.887,.148])
  body(amber,[.811,-2.232,-.339,.889,.145],[1.078,-2.187,-.339,.889,.155],[1.183,-1.886,-.339,.882,.147])
  body(navy,[1.17,-1.915,-.366,.878,.123],[1.987,-1.575,-.366,.843,.121])
  body(glass,[1.229,-1.902,-.38,.889,.137],[1.911,-1.613,-.38,.862,.137])
  body(amber,[1.971,-1.678,-.383,.883,.151],[2.043,-1.653,-.383,.893,.141],[2.117,-1.514,-.383,.781,.124])
  body(amber,[.808,-.437,2.252,.889,.115],[2.06,-.437,2.241,.889,.118],[2.215,-.319,2.147,.788,.094])
  // Wraparound rub strip, rear doors, front grille and roof beacon.
  b(navy,4.214,.103,1.827,.005,.433,0)
  b(navy,.182,.237,1.771,-2.208,.493,0)
  b(navy,.173,.179,1.775,2.208,.423,0)
  b(navy,.085,.293,.916,-2.239,.811,0)
  for(const y of [.751,.877])b('#718aa0',.037,.041,.753,-2.275,y,0)
  b(chrome,.019,.097,.482,-2.294,.513,0)
  b(navy,.061,.356,1.597,2.238,1.275,0)
  b(navy,.047,1.527,.036,2.235,1.279,0)
  b(chrome,.035,.126,.408,2.259,.714,0)
  b(navy,.375,.069,.871,-.984,2.142,0)
  b(apricot,.313,.151,.702,-.984,2.245,0)
  b(glow('#ffd333'),.287,.127,.705,-.984,2.288,0)
  b(sand,.259,.041,.61,-.984,2.362,0)
  for(const s of [-1,1]){
    b(navy,2.527,.524,.033,.918,1.447,s*.891)
    label(parent,'СТС',1.004,.468,.868,1.446,s*.9115,'#ffce32',navy).rotation.y=s>0?0:Math.PI
    for(let i=0;i<2;i++)b(sand,.096,.399,.019,1.573+i*.217,1.444,s*.916).rotation.z=-.367
    b(navy,1.677,.113,.034,-1.226,.913,s*.885)
    b(navy,.03,.719,.04,-.488,.841,s*.898)
    b(navy,.191,.063,.029,-.687,1.097,s*.906)
    b(amber,.112,.823,.096,-.524,1.579,s*.856)
    b(amber,.078,.863,.112,-1.616,1.566,s*.823).rotation.z=-.391
    b('#87c9de',.073,.423,.012,-1.267,1.612,s*.881).rotation.z=-.42
    b(navy,.159,.229,.147,-1.64,1.386,s*.895)
    b(amber,.135,.091,.149,-1.646,1.375,s*.896)
    b(navy,.05,.035,.612,-1.866,1.313,s*.375).rotation.x=.078*s
    b(navy,.078,.233,.37,-2.209,.849,s*.654)
    b(lamps,.073,.147,.261,-2.242,.85,s*.613)
    b(orange,.053,.141,.064,-2.212,.85,s*.785)
    b('#dc4033',.119,.388,.133,2.178,.761,s*.819)
    b(sand,.117,.086,.153,2.18,.815,s*.82)
    for(const x of [-1.421,1.412]){
      cyl(parent,navy,.419,.419,.273,x,.424,s*.789,12).rotation.x=Math.PI/2
      const wheel=moving(group(parent,x,radius,s*.812))
      wheels.push(wheel)
      cyl(wheel,'#202e3e',radius,radius,.242,0,0,0,16).rotation.x=Math.PI/2
      cyl(wheel,chrome,.222,.222,.022,0,0,s*.128,12).rotation.x=Math.PI/2
      for(let j=0;j<3;j++)box(wheel,navy,.049,.356,.012,0,0,s*.142).rotation.z=j*Math.PI/3
      cyl(wheel,amber,.082,.082,.014,0,0,s*.151,8).rotation.x=Math.PI/2
    }
  }
  return distance=>{for(const wheel of wheels)wheel.rotation.z=distance/radius}
}
