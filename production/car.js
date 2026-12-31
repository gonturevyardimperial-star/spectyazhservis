// Compact hatchback, local forward = −X. Roll takes metres travelled forward.
function buildCar(parent,kit,paint='#ef5140'){
  const {T,box,cyl,mesh,group}=kit
  const ink='#142b41',tyre='#172330',windowBlue='#275771',chrome='#e2f0f3',wheelMetal='#7598b0',wheels=[]
  const b=(...args)=>box(parent,...args)
  // Vary the length and width of each belt to form the curved bonnet, glass and roof.
  function belt(c,...levels){
    const points=[],indices=[]
    for(const [y,left,right,d,r] of levels){
      const offset=points.length/3
      for(let corner=0;corner<4;corner++){
        const x=corner===0||corner===3?right-r:left+r,z=corner<2?d-r:r-d
        for(let i=0;i<3;i++){
          const a=Math.PI*(corner/2+i/4)
          points.push(x+r*Math.cos(a),y,z+r*Math.sin(a))
        }
      }
      if(offset)for(let i=0;i<12;i++){
        const a=offset+i,b=offset+(i+1)%12
        indices.push(a-12,a,b,b,b-12,a-12)
      }
    }
    const last=points.length/3-12
    for(let i=1;i<11;i++)indices.push(0,i,i+1,last,last+i+1,last+i)
    const geo=new T.BufferGeometry()
    geo.setIndex(indices);geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
    const result=geo.toNonIndexed()
    geo.dispose();result.computeVertexNormals()
    mesh(parent,result,c,0,0,0)
  }
  belt(paint,[.65,-1.953,1.946,.83,.145],[.767,-1.916,1.951,.86,.206],[.923,-1.12,1.87,.811,.166])
  belt(ink,[.917,-1.132,1.75,.813,.137],[1.405,-.502,1.342,.705,.14])
  belt(windowBlue,[.963,-1.081,1.723,.813,.142],[1.196,-.781,1.53,.76,.14])
  belt('#39789a',[1.195,-.782,1.531,.761,.14],[1.362,-.568,1.392,.725,.14])
  belt(paint,[1.384,-.55,1.395,.737,.149],[1.466,-.423,1.326,.714,.17],[1.51,-.238,1.13,.572,.19])
  b(ink,3.54,.22,1.233,0,.395,0,.065)
  b(paint,1.74,.436,1.634,0,.486,0,.04)
  for(const s of [-1,1]){
    b(paint,.373,.422,1.626,s*1.77,.5,0,.09)
    b(ink,.133,.122,1.552,s*1.888,.34,0,.041)
    b(ink,1.87,.105,.094,0,.277,.792*s,.033)
    b(ink,.086,.51,.027,.311,1.161,s*.77).rotation.x=-s*.217
    b(paint,.142,.514,.064,1.277,1.151,s*.748,.025).rotation.x=-s*.206
    b(ink,.018,.504,.023,.311,.602,s*.817)
    for(const x of [.124,1.16])b(ink,.179,.048,.038,x,.799,s*.844,.015)
    b(ink,.158,.062,.144,-.701,.983,s*.82,.023)
    b(paint,.212,.118,.123,-.72,1.02,s*.897,.052)
    b(chrome,.026,.076,.073,-.619,1.017,s*.89,.012)
    b(ink,.087,.197,.424,-1.906,.681,s*.529,.04)
    b('#fff5cc',.061,.119,.342,-1.948,.686,s*.514,.028)
    b('#ffa51b',.062,.116,.065,-1.934,.686,s*.706,.017)
    b(ink,.1,.203,.413,1.919,.733,s*.551,.045)
    b('#af192d',.059,.133,.352,1.945,.726,s*.548,.029)
    b('#ffb438',.055,.052,.129,1.947,.726,s*.629,.016)
    for(const x of [-1.226,1.226]){
      const z=s*.687
      // Arches on the body remain still, the tyre, hub and spokes turn together.
      cyl(parent,ink,.375,.375,.464,x,.386,s*.566,20).rotation.x=Math.PI/2
      const wheel=moving(group(parent,x,.33,z));wheels.push(wheel)
      const rim=(c,r,h,d,n=16)=>{cyl(wheel,c,r,r,h,0,0,s*d,n).rotation.x=Math.PI/2}
      rim(tyre,.33,.287,0,20);rim(chrome,.221,.025,.146,20);rim(ink,.18,.018,.163,16)
      for(let k=0;k<5;k++){
        const a=k*Math.PI*.4
        box(wheel,wheelMetal,.047,.155,.018,Math.sin(a)*.11,Math.cos(a)*.11,s*.174).rotation.z=-a
      }
      rim(chrome,.072,.036,.182,10)
    }
  }
  b(ink,.106,.062,1.342,1.445,1.373,0,.019)
  b(ink,.079,.157,.655,-1.934,.666,0,.032)
  b(ink,.077,.124,1.012,-1.944,.436,0,.034)
  b(chrome,.035,.082,.362,-1.959,.548,0,.012)
  b(chrome,.049,.107,.416,1.946,.594,0,.016)
  b(ink,.065,.044,.85,-1.046,.991,0,.012)
  return distance=>{for(const wheel of wheels)wheel.rotation.z=distance/.33}
}
