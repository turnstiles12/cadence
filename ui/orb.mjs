export function paint(canvas){
  const c=canvas.getContext('2d')
  canvas.width=840;canvas.height=600
  c.translate(420,300)
  let seed=31
  const random=()=>((seed=seed*16807%2147483647)/2147483647)
  const {sin,cos,PI}=Math
  function glow(x,y,r,color){
    const g=c.createRadialGradient(x,y,0,x,y,r)
    g.addColorStop(0,color);g.addColorStop(1,'transparent')
    c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)
  }
  glow(0,0,300,'#5133c5')
  c.globalCompositeOperation='lighter'
  for(let i=0;i<480;i++){
    const x=random()*840-420,y=random()*520-260
    c.fillStyle='rgba(173,170,255,'+random()*.6+')'
    const size=random()**4*2+.65;c.fillRect(x,y,size,size)
  }
  c.rotate(-.31)
  const g=c.createLinearGradient(-176,-120,152,100)
  ;['#58e6ff','#637aff','#ac65ff','#fd96cf','#9367ff'].forEach((color,i)=>g.addColorStop(i/4,color))
  c.strokeStyle=g
  for(let j=0;j<210;j++){
    const u=j/209*2*PI
    c.beginPath()
    for(let i=0;i<=400;i++){
      const t=i/400*PI*2
      const r=178+18*sin(3*t+u)+10*cos(2*t-u)+6*sin(t*5+u)
      const x=r*cos(t),y=r*sin(t)*cos(u)+30*sin(t*2+u)*sin(u)+16*cos(u*2+t)
      c.lineTo(x,y)
    }
    c.lineWidth=j%5===0?1.75:.86
    c.globalAlpha=.16+.095*cos(u*2)
    c.stroke()
  }
  c.globalAlpha=1
  glow(-150,-60,92,'#167fad');glow(135,80,90,'#b43875')
}
