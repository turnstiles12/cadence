// Live microphone waveform: mirrored voice-band bars that move with the candidate's voice.
// Reads levels locally with an AnalyserNode. Nothing is recorded or sent anywhere.
export class MicWave {
  start(stream,canvas,onSpeaking=()=>{}){
    const ctx=this.ctx=new AudioContext()
    ctx.resume?.().catch(()=>{})
    const node=ctx.createAnalyser()
    node.fftSize=1024;node.smoothingTimeConstant=.72
    ctx.createMediaStreamSource(stream).connect(node)
    const wave=new Uint8Array(node.fftSize),freq=new Uint8Array(node.frequencyBinCount)
    const scale=Math.min(2,globalThis.devicePixelRatio||1)
    const W=canvas.width=Math.round(560*scale),H=canvas.height=Math.round(64*scale)
    const g=canvas.getContext('2d')
    const half=24,bars=new Float32Array(half)
    // Voice band: roughly 90 Hz to 4 kHz.
    const hz=ctx.sampleRate/node.fftSize,lo=Math.max(1,Math.round(90/hz)),hi=Math.round(4000/hz)
    let heard=-1e9,speaking=false
    const draw=now=>{
      node.getByteTimeDomainData(wave);node.getByteFrequencyData(freq)
      let sum=0
      for(const v of wave){const x=(v-128)/128;sum+=x*x}
      const rms=Math.sqrt(sum/wave.length)
      if(rms>.035)heard=now
      const on=now-heard<400
      if(on!==speaking){speaking=on;onSpeaking(on)}
      const gain=Math.min(1,rms*7)
      for(let i=0;i<half;i++){
        const a=lo+Math.floor((hi-lo)*(i/half)**1.6),b=lo+Math.floor((hi-lo)*((i+1)/half)**1.6)
        let peak=0
        for(let j=a;j<=b;j++)peak=Math.max(peak,freq[j])
        const target=Math.min(1,(peak/255)**1.5*1.25*(.35+gain))
        bars[i]+=(target-bars[i])*(target>bars[i]?.55:.18)
      }
      g.clearRect(0,0,W,H)
      const count=half*2,step=W/count,width=step*.56
      const fill=g.createLinearGradient(0,0,W,0)
      ;['#58e6ff','#8f7bff','#fd96cf','#8f7bff','#58e6ff'].forEach((c,i)=>fill.addColorStop(i/4,c))
      g.fillStyle=fill
      for(let i=0;i<count;i++){
        const level=bars[i<half?half-1-i:i-half]
        const h=Math.max(3*scale,level*H*.94)
        g.globalAlpha=speaking?.95:.4
        const x=i*step+(step-width)/2,y=(H-h)/2
        g.beginPath();g.roundRect?g.roundRect(x,y,width,h,width/2):g.rect(x,y,width,h);g.fill()
      }
      this.frame=requestAnimationFrame(draw)
    }
    this.frame=requestAnimationFrame(draw)
  }
  stop(){cancelAnimationFrame(this.frame);this.ctx?.close().catch(()=>{});this.ctx=null}
}
