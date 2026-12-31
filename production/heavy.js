// The three front ends share the axle position and cab mounting points,
// but the bonnet, glass rake, grille and roof have independent profiles.
function heavyCab(node,kit,kind){
  const {T,box,mesh,beam,label,compact}=kit
  const man=kind===3,bonnet=kind===5
  const paint=man?'#e6e5df':bonnet?'#9c4733':'#697f89'
  const ink='#181b1e',trim='#33383b',rubber='#24272a',alloy='#a6adb0',chrome='#d8d8d1'
  const amber='#d88623',lamp='#fcf8de',rear=-.695
  const radius=bonnet?.833:.916,front=bonnet?-1.927:-2.504
  const sill=bonnet?1.298:man?1.557:1.494,header=bonnet?2.057:man?2.236:2.144
  const rake=bonnet?.245:man?.126:.163,upper=front+rake
  const b=(...a)=>box(node,...a)
  const bar=(c,a,d,w,h=w)=>beam(node,c,a,d,w,h)
  function finish(color,roughness,metalness){
    if(compact)return color
    const material=new T.MeshStandardMaterial({color,roughness,metalness})
    material.userData.finish=true
    return material
  }
  const enamel=finish(paint,.3,.21),glass=finish('#2c404d',.149,.38)
  function solid(points,indices,c){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return mesh(node,geometry,c,0,0,0)
  }
  // Loft rounded horizontal profiles. Keep corners smooth and the top flat.
  function shell(c,rows){
    const points=[],indices=[],n=compact?2:4,count=4*(n+1)
    for(const [y,w,z,back,r] of rows){
      const offset=points.length/3
      for(let k=0;k<4;k++){
        const x=(k===0||k===3?1:-1)*(w-r),v=k<2?back-r:z+r
        for(let j=0;j<=n;j++){
          const a=(k+j/n)*Math.PI/2
          points.push(x+r*Math.cos(a),y,v+r*Math.sin(a))
        }
      }
      if(offset)for(let j=0;j<count;j++){
        const u=offset+j,v=offset+(j+1)%count
        indices.push(u-count,u,v-count,u,v,v-count)
      }
    }
    const last=points.length/3-count
    for(let i=1;i<count-1;i++)indices.push(0,i,i+1,last,last+i+1,last+i)
    return solid(points,indices,c)
  }
  // Behind the front axle the lower body is cut away for the access steps.
  b(ink,1.215,.38,1.557,0,.603,-1.621)
  shell(enamel,[
    [.807,radius-.026,front+.037,rear-.025,.082],
    [.866,radius,front,rear,.111],[sill-.046,radius,front,rear,.116],
    [sill,radius-.014,front+.008,rear-.005,.116]
  ])
  if(bonnet){
    shell(enamel,[
      [.696,.782,-2.478,-1.851,.105],[1.028,.77,-2.485,-1.855,.128],
      [1.124,.731,-2.419,-1.846,.144],[1.264,.673,-1.981,-1.81,.071]
    ])
    for(const s of [-1,1]){
      bar(paint,[s*.493,1.116,-2.441],[s*.448,1.274,-1.956],.034,.022)
      b(ink,.195,.015,.096,s*.287,1.266,-1.977).rotation.x=-.26
    }
  }
  // One curved windscreen with two recessed weather strips and a visor.
  const top=radius-.047
  shell(glass,[
    [sill-.014,radius-.009,front-.011,rear-.019,.112],
    [header,top,upper,rear-.027,.117]
  ])
  const screenW=2*radius-.212
  b(ink,screenW,.048,.045,0,sill+.017,front-.009)
  b(ink,screenW-.069,.036,.047,0,header-.018,upper-.009)
  b(trim,screenW-.091,.079,.014,0,header-.087,upper-.028).rotation.x=Math.atan(rake/(header-sill))
  for(const s of [-1,1]){
    // Cab doors, sloping windscreen pillars and quarter lights.
    const pillar=(z0,z1,width,color)=>bar(color,
      [s*(radius-.01),sill,z0],[s*top,header,z1],.044,width)
    pillar(front+.104,upper+.095,.117,paint)
    pillar(front+.323,upper+.281,.038,ink)
    pillar(rear-(bonnet?.144:.486),rear-(bonnet?.146:.485),.062,ink)
    const backDepth=bonnet?.143:.468
    pillar(rear-backDepth/2-.022,rear-backDepth/2-.022,backDepth,paint)
    b(paint,.109,header-sill+.018,.118,s*(top-.031),(sill+header)/2,rear-.063,.019)
    b(trim,.019,sill-.847,.013,s*radius,(sill+.852)/2,rear-backDepth-.034)
    b(ink,.024,.054,.151,s*(radius+.001),sill-.127,rear-backDepth-.167)
    b(alloy,.028,.016,.114,s*(radius+.009),sill-.119,rear-backDepth-.165)
    b(ink,.016,.037,backDepth,s*(radius-.003),sill-.064,rear-backDepth/2-.026)
    // The stalks wrap around the front corners, clear of the glass.
    const mirrorZ=front+.136,mirrorX=bonnet?.956:.994
    for(const y of [sill+.106,header-.064]){
      bar(rubber,[s*(radius-.086),y,front+.18],[s*mirrorX,y,mirrorZ],.036)
    }
    b(ink,.117,header-sill-.128,.135,s*mirrorX,(header+sill)/2+.021,mirrorZ,.036)
    b(trim,.101,.031,.138,s*mirrorX,sill+.291,mirrorZ)
    b('#72828b',.089,header-sill-.224,.012,s*mirrorX,(header+sill)/2+.017,mirrorZ+.068)
    const wiperX=s*(radius-.133)*.5
    bar(ink,[wiperX-.263,sill+.043,front-.027],[wiperX+.264,sill+.093,front-.021],.019)
    if(!compact)bar(rubber,[wiperX-.194,sill-.013,front-.034],[wiperX+.048,sill+.078,front-.029],.017)
  }
  // Folded back wall with pressed vertical ribs under the roof fairing.
  b(paint,top*2-.061,header-sill+.023,.058,0,(sill+header)/2,rear-.053)
  for(const x of [-.61,-.381,.381,.61])b(paint,.036,header-sill-.134,.046,x,(sill+header)/2,rear-.028)
  b(ink,bonnet?1.071:.766,.412,.035,0,sill+.326,rear-.034)
  b('#334451',bonnet?1.019:.716,.357,.031,0,sill+.326,rear-.019)
  const roof=man?2.946:bonnet?2.254:2.571
  shell(enamel,[
    [header-.011,top+.011,upper-.048,rear-.006,.103],
    [header+.071,top+.026,upper-.045,rear,.119],
    [roof-.101,top-.003,upper+(man?.106:.052),rear-.012,.16],
    [roof-.031,top-.067,upper+(man?.223:.116),rear-.044,.156],
    [roof,top-.134,upper+(man?.294:.19),rear-.085,.133]
  ])
  if(!bonnet){
    b(rubber,1.71,.077,.196,0,header+.01,upper-.068,.027)
    b(paint,1.697,.036,.201,0,header+.053,upper-.064,.014)
    for(const x of [-.712,.712])b(amber,.117,.026,.027,x,header+.022,upper-.168)
    for(const s of [-1,1]){
      const x=s*(top+.013)
      b(paint,.091,roof-header-.082,.144,x,(roof+header)/2-.024,rear-.094,.027)
      if(man){
        b(trim,.023,.174,.431,x,header+.229,-1.186,.01)
        for(let j=0;j<3;j++)b(ink,.034,.022,.39,x,header+.178+j*.048,-1.188)
      }
    }
    b(trim,.695,.032,.499,0,roof+.008,-1.473,.015)
    b('#495257',.637,.023,.453,0,roof+.018,-1.473)
  }
  for(const s of [-1,1])for(const x of [.436,.58]){
    b(paint,.047,.034,bonnet?.544:1.071,s*x,roof+.002,bonnet?-1.126:-1.409,.014)
  }
  // Pressed wing and dark lip follow the wheel, rather than hiding its rim.
  for(const s of [-1,1]){
    const points=[],indices=[],steps=compact?8:15
    for(let i=0;i<=steps;i++){
      const a=i/steps*Math.PI
      for(const [x,r] of [[.704,.463],[.906,.468],[.942,.459],[.942,.413],[.889,.404]]){
        points.push(s*x,.394+Math.sin(a)*r,-1.73+Math.cos(a)*r)
      }
      for(let j=0;i>0&&j<4;j++){
        const k=i*5+j,quad=[k-5,k,k+1,k-5,k+1,k-4]
        indices.push(...(s>0?quad.reverse():quad))
      }
    }
    solid(points,indices,bonnet?paint:rubber)
    b(trim,.27,.374,.51,s*.744,.607,-.987,.029)
    for(const y of [.394,.578,.756]){
      b(alloy,.308,.038,.413,s*.775,y,-.985)
      if(!compact)b(ink,.019,.016,.393,s*.903,y+.019,-.985)
    }
    b(paint,.227,.411,.293,s*.768,.615,-2.316,.056)
    b(amber,.029,.053,.094,s*.879,.713,-2.323)
  }
  // Horizontal chrome bands, recessed grille, corner lamps and skid trim.
  const nose=bonnet?-2.494:-2.512
  const maskHeight=bonnet?.402:man?.732:.661
  const maskY=bonnet?.87:man?1.125:1.116,maskW=bonnet?1.02:man?1.375:1.245
  b(ink,maskW,maskHeight,.043,0,maskY,nose,.041)
  const slots=bonnet?3:man?4:5
  for(let i=0;i<slots;i++){
    const y=maskY-maskHeight/2+.065+i*(maskHeight-(man?.32:.129))/(slots-1)
    b(man?trim:alloy,maskW-.19+i*.034,man?.048:.031,.026,0,y,nose-.025)
  }
  if(man){
    b(chrome,1.31,.028,.035,0,1.471,nose-.029)
    b(chrome,1.024,.027,.035,0,1.238,nose-.03)
    label(node,'MAN',.555,.194,0,1.359,nose-.044,'#f1f0eb','transparent').rotation.y=Math.PI
    for(const s of [-1,1]){
      bar(chrome,[s*.507,1.238,nose-.025],[s*.671,1.47,nose-.025],.029)
      b(ink,.042,.493,.029,s*.808,1.153,-2.499)
    }
  }
  b(bonnet?trim:paint,1.775,.364,.266,0,.573,-2.406,.066)
  b(rubber,1.67,.077,.209,0,.383,-2.411,.025)
  b(ink,.976,.223,.048,0,.565,-2.517,.024)
  for(const y of [.528,.603])b(trim,.903,.021,.022,0,y,-2.541)
  b(chrome,.423,.103,.015,0,.607,-2.552)
  for(const s of [-1,1]){
    const y=bonnet?.884:.644,x=s*(bonnet?.639:.689),z=bonnet?-2.482:-2.524
    b(rubber,.334,.166,.043,x,y,z,.021)
    b('#aebec1',.281,.109,.029,x,y,z-.016,.011)
    b(lamp,.259,.029,.013,x,y+.042,z-.027)
    b(amber,.03,.084,.013,x+s*.125,y-.012,z-.029)
    b(lamp,.089,.056,.014,x-s*.066,y-.012,z-.027)
    b(trim,.211,.062,.032,s*.714,.477,-2.537)
    b(chrome,.087,.043,.012,s*.703,.478,-2.553)
  }
}
