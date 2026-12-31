// Short-wheelbase coupé. The tow rig relies on the wheel centres, radius and
// nose hard point below. Local forward is −X and roll takes metres travelled.
function buildCar(parent,kit,paint='#e2e4e3'){
  const {T,box,cyl,mesh,group,ball,beam,glow,compact}=kit
  const rubber='#181a1d',black='#0c1015',chrome='#c5cbcf',graphite='#3c434b',rim='#949ca3'
  const finish=(color,metalness,roughness)=>{
    const mat=new T.MeshStandardMaterial({color,metalness,roughness})
    mat.userData.finish=true
    return mat
  }
  const enamel=finish(paint,.41,.235),glass=finish('#24303a',.54,.145),lamps=glow('#f4fbff')
  const wheels=[],pi=Math.PI,axle=1.226
  function patch(mat,nu,nv,point,flip=false){
    const g=new T.BufferGeometry(),v=[],faces=[]
    for(let j=0;j<=nv;j++)for(let i=0;i<=nu;i++){
      v.push(...point(i/nu,j/nv,i,j))
      if(i&&j){
        const d=j*(nu+1)+i,a=d-nu-2,b=a+1,c=d-1
        if(flip)faces.push(a,c,b,b,c,d)
        else faces.push(a,b,c,b,d,c)
      }
    }
    g.setAttribute('position',new T.Float32BufferAttribute(v,3))
    g.setIndex(faces);g.computeVertexNormals()
    mesh(parent,g,mat,0,0,0)
  }
  function seam(c,r,points){
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    mesh(parent,new T.TubeGeometry(path,points.length*(compact?1:2),r,compact?4:6,false),c,0,0,0)
  }
  // Loft the stamped panels over the wheel openings. Each cross-section runs
  // from one sill over the fender crowns and centre of the hood to the other.
  const stations=[[-1.987,.584,.754],[-1.92,.636,.809],[-1.73,.672,.857],[-1.23,.72,.883],
    [-.81,.783,.859],[-.35,.822,.844],[.27,.833,.845],[.8,.851,.871],[1.21,.863,.912],
    [1.57,.852,.898],[1.89,.839,.853],[1.986,.802,.795]]
  function section(x){
    const i=Math.max(1,stations.findIndex(v=>v[0]>=x)),lo=stations[i-1],hi=stations[i]
    const t=clamp((x-lo[0])/(hi[0]-lo[0]))
    const y=lo[1]+(hi[1]-lo[1])*t,w=lo[2]+(hi[2]-lo[2])*t
    const front=Math.exp(-((x+1.26)**2)/.26),rear=Math.exp(-((x-1.22)**2)/.27)
    const swell=.132*front+.09*rear,lip=y+swell-.04
    const dx=Math.abs(x)-axle
    const edge=Math.abs(dx)<.377?.318+Math.sqrt(.377**2-dx**2):.182
    const side=lip-edge
    return [[0,y],[.38*w,y-.006],[.63*w,y+.22*swell-.01],[.785*w,y+.84*swell-.012],
      [.895*w,y+swell-.014],[.957*w,lip],[.994*w,edge+.83*side],[w,edge+.66*side],
      [.992*w,edge+.4*side],[.978*w,edge+.14*side],[.972*w,edge],[.887*w,edge+.003]]
  }
  const xs=stations.map(row=>row[0])
  for(const x of [-axle,axle]){
    const n=compact?10:20
    xs.push(x-.378,x+.378)
    for(let i=0;i<=n;i++)xs.push(x+.37699*Math.cos(i*pi/n))
  }
  xs.sort((a,b)=>a-b)
  const rows=xs.map(section)
  function point(i,j){
    const [z,y]=rows[j][Math.abs(i-11)]
    const x=xs[j]
    const sweep=x< -1.7?.176*smooth((-x-1.7)/.287)*(z/.754)**2:0
    return [x+sweep,y,Math.sign(i-11)*z]
  }
  patch(enamel,22,xs.length-1,(_,v,i,j)=>point(i,j))
  for(const sign of [-1,1]){
    const j=sign<0?0:xs.length-1
    patch(enamel,14,1,(u,v,i)=>{
      const [x,y,z]=point(i+4,j)
      return [x,.19+v*(y-.19),z]
    },sign>0)
  }
  box(parent,black,3.83,.083,1.22,0,.209,0,.025)
  // Continuous curved glazing, roof and rear screen share the exact same edges.
  const spine=[[-1.037,.753,.744,.142],[-.825,.923,.711,.098],[-.585,1.083,.671,.064],
    [-.32,1.217,.619,.038],[-.147,1.269,.598,.012],[.139,1.287,.598,0],
    [.425,1.253,.613,-.016],[.607,1.195,.634,-.031],[.934,1.082,.67,-.068],
    [1.24,.961,.703,-.104],[1.51,.85,.738,-.138]]
  function canopy(s,j){
    const [x,y,w,d]=spine[j]
    return [x+d*s*s,y-.069*s*s, s*w]
  }
  for(const [a,b,c] of [[0,3,glass],[3,7,enamel],[7,10,glass]]){
    patch(c,compact?6:14,b-a,(u,v,i,j)=>canopy(2*u-1,j+a))
  }
  if(!compact){
    for(const j of [3,7])seam(black,.009,[-1,-.5,0,.5,1].map(s=>canopy(s,j)))
    seam(graphite,.013,[-1,-.5,0,.5,1].map(s=>canopy(s,0)))
  }
  for(const s of [-1,1]){
    function pane(t,j){
      const [x,y,z]=canopy(s,j)
      return [x,y*t+(.727+.055*(x+1))*(1-t),z*t+s*.79*(1-t)]
    }
    patch(glass,10,3,(u,v,i)=>pane(v,i),s<0)
    for(const [a,b,r] of [[0,3,.033],[3,7,.025],[7,10,.065]])
      seam(paint,r,spine.slice(a,b+1).map((_,i)=>canopy(s,a+i)))
    seam(black,.021,[pane(.09,6),pane(.96,6)])
    seam(black,.014,[[-.85,.803,.753*s],[-.34,.83,.761*s],[.317,.85,.766*s],[1.17,.908,.745*s]])
    // Swept crease, sculpted sill and small door hardware.
    box(parent,graphite,1.72,.073,.105,0,.201,.809*s,.027)
    box(parent,paint,1.66,.08,.096,0,.247,.809*s,.024)
    box(parent,graphite,.174,.031,.033,.432,.777,.845*s,.012)
    if(!compact){
      seam('#72787c',.006,[[-.699,.261,.829*s],[-.62,.251,.829*s],[.489,.254,.849*s],[.677,.41,.86*s],[.703,.817,.865*s]])
      seam('#92999f',.006,[[-1.94,.643,.397*s],[-1.624,.687,.451*s],[-1.199,.733,.477*s],[-.921,.77,.557*s]])
    }
    beam(parent,black,[-.638,.842,.733*s],[-.65,.895,.935*s],.042)
    ball(parent,black,.113,.056,.136,-.642,.91,.927*s)
    ball(parent,paint,.116,.048,.132,-.655,.935,.929*s)
    ball(parent,chrome,.016,.034,.098,-.54,.914,.934*s)
    // Swept lamp lenses and paired projector elements.
    const head=group(parent,-1.824,.615,.612*s)
    head.rotation.z=.352
    head.rotation.y=s*.349
    ball(head,black,.139,.058,.191,0,0,0)
    for(const z of [-.067,.056])ball(head,chrome,.068,.043,.061,-.048,.023,z)
    box(head,lamps,.03,.021,.291,-.111,.036,0,.009)
    box(parent,black,.046,.138,.222,-1.879,.33,.604*s,.021).rotation.y=s*.339
    box(parent,graphite,.099,.042,.402,-1.871,.202,.578*s,.019).rotation.y=s*.349
    box(parent,black,.056,.127,.53,1.971,.683,.497*s,.051)
    box(parent,'#b11122',.045,.074,.497,1.996,.699,.498*s,.027)
    box(parent,'#ed352c',.026,.018,.443,2.016,.711,.5*s,.008)
    for(const [r,x,c] of [[.056,1.947,rim],[.042,1.96,black]])
      cyl(parent,c,r,r,.155,x,.265,s*.588,14).rotation.z=pi/2
    for(const x of [-axle,axle]){
      const z=s*.687
      cyl(parent,black,.365,.365,.235,x,.326,.56*s,24).rotation.x=pi/2
      const wheel=moving(group(parent,x,.33,z));wheels.push(wheel)
      const disc=(c,r,h,d,n=32)=>{cyl(wheel,c,r,r,h,0,0,s*d,n).rotation.x=pi/2}
      disc(rubber,.33,.263,0);disc('#212327',.314,.277,0)
      disc(chrome,.246,.024,.136);disc(black,.227,.017,.151)
      disc(graphite,.178,.018,.16);disc(rim,.153,.01,.17)
      if(!compact)box(parent,'#9b2b20',.082,.132,.029,x+.14,.334,s*.864,.018)
      for(let k=0;k<5;k++)for(const d of [-1,1]){
        const a=k*.4*pi
        const end=a+d*.262
        beam(wheel,d<0?chrome:rim,[.04*Math.sin(a),.04*Math.cos(a),s*.198],
          [.232*Math.sin(end),.232*Math.cos(end),s*.176],.024,.019)
      }
      disc(graphite,.061,.041,.19,16);disc(chrome,.035,.01,.215,12)
      if(!compact)for(let k=0;k<5;k++){
        const a=k*.4*pi
        cyl(wheel,black,.006,.006,.014,.047*Math.sin(a),.047*Math.cos(a),s*.212,6).rotation.x=pi/2
      }
    }
  }
  box(parent,graphite,.157,.046,.848,-1.939,.202,0,.016)
  box(parent,black,.099,.194,.886,-1.961,.345,0,.042)
  for(const y of [.302,.352,.402])box(parent,graphite,.029,.012,.821,-1.998,y,0)
  box(parent,chrome,.024,.089,.42,-1.991,.497,0,.01)
  box(parent,black,.052,.11,1.59,1.957,.238,0,.038)
  box(parent,chrome,.042,.11,.433,1.984,.48,0,.013)
  return distance=>{for(const wheel of wheels)wheel.rotation.z=distance/.33}
}
