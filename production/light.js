// Cab and fascia only. Wheels, chassis and vehicle placement belong to the carrier.
function lightCab(node,kit,kind){
  const {T,box,cyl,mesh,group,beam,ball,glow,label,compact}=kit
  const ford=kind===1,next=kind===2
  const colour=ford?'#ecebe5':next?'#b9c9d1':kind===4?'#9eaaa5':'#687176'
  const black='#131719',poly='#303438',rubber='#24292d',chrome='#b9c1c6',lens='#c9d6de'
  const amber='#d88218',lamp=glow('#fff7d9')
  function finish(color,metalness,roughness){
    const material=new T.MeshStandardMaterial({color,metalness,roughness})
    material.userData.finish=true
    return material
  }
  const paint=finish(colour,.245,.238),glass=finish('#253644',.51,.128)
  const roof=next?2.19:ford?2.11:2.08
  const base=next?1.066:ford?1.171:1.123
  const nose=next?-2.091:ford?-2.174:-2.021
  const brow=next?-1.749:ford?-1.544:-1.637
  const rear=-.695,top=roof-.187
  const b=(...args)=>box(node,...args)
  function patch(mat,n,m,point,flip=false){
    const g=new T.BufferGeometry(),vertices=[],indices=[]
    for(let j=0;j<=m;j++)for(let i=0;i<=n;i++){
      vertices.push(...point(i/n,j/m,i,j))
      if(i&&j){
        const d=vertices.length/3-1,c=d-1,b=d-n-1,a=b-1
        if(flip)indices.push(a,c,b,b,c,d)
        else indices.push(a,b,c,b,d,c)
      }
    }
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
    g.setIndex(indices);g.computeVertexNormals()
    mesh(node,g,mat,0,0,0)
  }
  function line(mat,r,points){
    for(let i=1;i<points.length;i++)beam(node,mat,points[i-1],points[i],r)
  }
  // Surface follows the rounded front corners, stamped hood, cowl, screen
  // and transverse curvature of the roof. Each adjoining patch shares its lip.
  const belt=[
    [.218,.809,-2.499,.113],[.271,.881,-2.56,.171],[.51,.894,-2.544,.169],
    [.579,.897,-2.513,.171],[.641,.898,-2.483,.153],
    [ford?.903:.853,.893,ford?-2.435:-2.412,.135],
    [ford?1.01:.941,.882,ford?-2.386:-2.342,.133],
    [base-.037,.873,nose-.052,.116],[base,.872,nose,.105],
    [base+.033,.868,nose+.022,.101],
    [top-.031,.808,brow-.018,.091],[top,.814,brow,.094],
    [roof-.099,.837,brow+.041,.121],[roof-.043,.817,brow+.122,.113],
    [roof-.019,.782,brow+.226,.085],[roof-.017,.778,rear-.132,.035],
    [roof-.049,.757,rear-.039,.008],[roof-.099,.744,rear,0]
  ]
  function front(j,u){
    const [y,w,z,curve]=belt[j],a=Math.abs(u),e=a**2
    const rise=j>=12?.016*(1-e):j>=5&&j<=7?.026*(1-e)+.014*Math.exp(-((a-.705)**2)/.012):0
    return [w*u,y+rise,z+curve*(.42*e+.58*e**4)]
  }
  const width=compact?8:18
  for(const [lo,hi,mat] of [[0,3,poly],[3,8,paint],[8,9,rubber],[9,10,glass],[10,11,black],[11,17,paint]])
    patch(mat,width,hi-lo,(u,v,i,j)=>front(j+lo,2*u-1),true)
  // Back panel with pressed channels and a rear-view pane.
  b(colour,1.642,top-.212,.109,0,(top+.212)/2,rear-.068,.049)
  patch(paint,width,1,(u,v)=>v?front(17,2*u-1):[.81*(2*u-1),top-.04,rear-.018])
  b(rubber,1.069,.476,.016,0,top-.336,rear-.012,.026)
  b('#26343d',1.002,.418,.019,0,top-.334,rear-.01,.021)
  for(const x of [-.61,-.31,0,.31,.61])b(colour,.057,.689,.022,x,.88,rear-.011,.01)
  b(poly,1.386,.079,1.598,0,.311,-1.549)
  for(const s of [-1,1]){
    // Lower side skin with a semicircular wheel well around the shared axle.
    const n=compact?9:18
    const arch=[[-2.386,.219],[-2.153,.219],[-2.126,.339]]
    for(let k=0;k<=n;k++){
      const a=k*Math.PI/n
      arch.push([-1.73-.389*Math.cos(a),.343+.389*Math.sin(a)])
    }
    arch.push([-1.332,.332],[-1.32,.219],[-.793,.219],[rear,.286])
    patch(paint,arch.length-1,4,(u,v,i,j)=>{
      const [z,y]=arch[i]
      const f=front(j===4?8:j===3?5:j+1,s)
      const depth=i===0?f[2]:Math.max(z,f[2])
      return [s*[.865,.895,.903,.895,.872][j],y+(base-y)*[0,.13,.42,.8,1][j],depth]
    },s>0)
    // Corner infill at the short bumper returns.
    patch(poly,1,3,(u,v,i,j)=>i?[s*.895,belt[j][0],-2.116]:front(j,s),s>0)
    line(poly,.04,arch.slice(2,n+5).map(([z,y])=>[.894*s,y,z]))
    b(black,.145,.089,.587,s*.839,.235,-1.011,.023)
    b(chrome,.114,.019,.459,s*.856,.282,-1.017,.006)
    // Window edges follow a deeper A pillar on the raked Transit windshield.
    const side=(u,v)=>{
      const z0=nose+.105+(brow+.094-nose-.105)*v
      return [s*(.872-.058*v),base+(top-base)*v,z0+(rear-z0)*u]
    }
    patch(paint,1,1,side,s>0)
    const pane=(u,v)=>{
      const a=side(.073+.78*u,.048+.907*v)
      a[0]+=.009*s
      return a
    }
    patch(black,1,1,pane,s>0)
    patch(glass,1,1,(u,v)=>{
      const a=pane(.029+.942*u,.032+.918*v);a[0]+=.006*s;return a
    },s>0)
    line(rubber,.026,[pane(.345,0),pane(.172,.992)].map(([x,y,z])=>[x+.012*s,y,z]))
    line('#4d5358',.013,[[.889*s,.307,-.84],[.903*s,.731,-.829],[.882*s,base,-.83],pane(1,.965)])
    b(poly,.044,.069,.189,s*.894,base-.112,-.975,.016)
    // Finish the upper side reveal from brow to the integral roof lip.
    patch(paint,6,1,(u,v,i)=>{
      const p=front(11+i,s)
      return v?p:[.814*s,top,p[2]]
    },s>0)
    b(colour,.075,.148,.154,s*.78,top+.061,rear-.08,.018)
    b(rubber,.021,.029,1.019,s*.898,.826,-1.211,.008)
    if(!compact){
      const ridge=[5,6,7].map(j=>{
        const [x,y,z]=front(j,s*(next?.682:.621));return [x,y+.01,z-.004]
      })
      line(colour,.017,ridge)
      line(rubber,.013,[-.65,-.261,.197].map(a=>{
        const [x,y,z]=front(9,a+s*.363)
        return [x,y+.024+.038*(a+.65),z+.003]
      }))
    }
    // Mirror arms and split convex mirror with side marker.
    const mirror=group(node,.995*s,base+.197,nose+.427)
    for(const dy of [-.107,.098])beam(mirror,poly,[-s*.149,dy+.036,.007],[0,dy,-.036],.035)
    box(mirror,rubber,.127,.326,.143,0,0,0,.043)
    box(mirror,chrome,.104,.192,.019,0,.046,.069,.009)
    box(mirror,'#77838c',.104,.065,.018,0,-.093,.069,.007)
    box(mirror,amber,.108,.028,.021,0,-.074,-.068,.009)
    // Lamps wrap backwards at the corners, not flat across the grille.
    const angle=ford?.437:next?.189:.268
    const head=group(node,s*.683,ford?.817:.771,-2.416)
    head.rotation.y=-s*.326
    head.rotation.z=s*angle
    head.rotation.x=-.207
    box(head,rubber,.427,.207,.133,0,0,0,.042)
    box(head,lens,.391,.166,.057,0,.003,-.059,.024)
    for(const dx of [-.086,.041]){
      cyl(head,chrome,.061,.061,.042,dx*s,0,-.083,12).rotation.x=Math.PI/2
      cyl(head,lamp,.044,.044,.014,dx*s,0,-.104,12).rotation.x=Math.PI/2
    }
    box(head,amber,.048,.125,.026,.153*s,0,-.089,.012)
    box(head,lamp,.304,.019,.024,-.017*s,.067,-.088,.007)
    const fog=group(node,.694*s,.389,-2.477)
    fog.rotation.y=-s*.298
    box(fog,black,.251,.137,.077,0,0,0,.029)
    cyl(fog,lens,.049,.049,.028,0,0,-.041,12).rotation.x=Math.PI/2
  }
  // Model-specific intakes, bright surround and grille slats.
  const y0=ford?.488:next?.572:.539,y1=ford?.916:next?.886:.851
  function grille(t){
    if(ford)return .364+.127*Math.min(1,t/.67)-.072*Math.max(0,(t-.71)/.29)
    if(next)return .406+.063*t
    return .385
  }
  const intake=(u,v,offset=0)=>{
    const x=(2*u-1)*(grille(v)+offset)
    return [x,y0+v*(y1-y0)+offset*(2*v-1),-2.559+.105*v+.103*x*x+.4*offset]
  }
  patch(chrome,8,8,(u,v)=>intake(u,v,.019),true)
  patch(black,8,8,(u,v)=>intake(u,v),true)
  for(let i=1;i<=5;i++){
    const v=i/6
    const pts=[0,.25,.5,.75,1].map(u=>{
      const [x,y,z]=intake(u,v);return [x,y,z-.007]
    })
    line(next&&i===4?chrome:'#4d5358',next?.023:.016,pts)
  }
  if(ford){
    ball(node,chrome,.118,.049,.019,0,.855,-2.493)
    ball(node,'#1c3551',.108,.039,.018,0,.855,-2.501)
    if(!compact)label(node,'FORD',.135,.045,0,.855,-2.521,'#eceeea','transparent').rotation.y=Math.PI
  }else if(next){
    b(chrome,.135,.134,.034,0,.842,-2.489,.029)
    b('#39414b',.112,.109,.029,0,.842,-2.506,.018)
    if(!compact)label(node,'ГАЗ',.096,.051,0,.847,-2.523,'#eef2ed','transparent').rotation.y=Math.PI
  }
  b(black,.947,.137,.059,0,.342,-2.529,.021)
  b('#deded6',.447,.089,.012,0,.351,-2.554,.004)
  for(const x of [-.531,-.287,0,.287,.531]){
    const length=rear-brow-.409
    b(colour,.043,.018,length,x,roof-.012,(rear+brow)/2+.046,.006)
  }
  b(colour,1.597,.065,.146,0,roof-.059,rear-.087,.026)
  b('#9f3426',.382,.039,.018,0,roof-.071,rear-.009,.005)
}
