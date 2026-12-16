import {Conversation,Prosody,Caption} from './turns.mjs'

// On-screen captions from the browser's speech recognizer (Chrome, Edge, Safari). Display only.
export class LiveCaptions {
  base=0;count=0;carry='';on=false
  constructor(onText){this.onText=onText}
  start(){
    const Recognizer=globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition
    if(!Recognizer)return false
    const r=this.r=new Recognizer()
    r.continuous=true;r.interimResults=true;r.lang='en-US'
    r.onresult=e=>{
      this.count=e.results.length
      let final='',interim=''
      for(let i=this.base;i<e.results.length;i++){
        const text=e.results[i][0]?.transcript||''
        if(e.results[i].isFinal)final+=text;else interim+=text
      }
      this.final=final
      if(this.on)this.onText((this.carry+' '+final).trim(),interim.trim())
    }
    // Chrome ends continuous sessions on its own. Keep finished words and restart.
    r.onend=()=>{
      this.carry=(this.carry+' '+(this.final||'')).trim();this.final='';this.base=0;this.count=0
      if(this.on)setTimeout(()=>{if(this.on)try{r.start()}catch{}},150)
    }
    r.onerror=e=>{if(!['no-speech','aborted'].includes(e.error)){this.on=false;this.dead=true}}
    this.on=true
    try{r.start()}catch{this.on=false}
    return this.on
  }
  // Start a new caption from here on.
  mark(){this.base=this.count;this.carry='';this.final='';this.onText('','')}
  pause(muted){
    if(!this.r||this.dead)return
    if(muted){this.on=false;this.r.abort()}
    else if(!this.on){this.on=true;try{this.r.start()}catch{}}
  }
  stop(){this.on=false;this.r?.abort()}
}

export class HostedVoice {
  log=new Conversation()
  abort=new AbortController()
  audio=new Audio()
  async start(config,delivery,notify,fail,hooks={}){
    this.audio.autoplay=true
    this.audio.playsInline=true
    const signal=this.abort.signal
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})
    if(signal.aborted){stream.getTracks().forEach(t=>t.stop());return}
    this.stream=stream
    if(delivery){this.prosody=new Prosody();this.prosody.start(stream)}
    hooks.stream?.(stream)
    const caption=new Caption()
    const show=()=>hooks.caption?.(caption.view())
    let interrupted=false
    this.live=new LiveCaptions((final,interim)=>{if(!this.ending&&caption.speech(final,interim))show()})
    hooks.live?.(this.live.start())
    const pc=this.pc=new RTCPeerConnection()
    pc.ontrack=({streams})=>{
      this.audio.srcObject=streams[0]
      this.audio.play().catch(()=>{if(!this.ending)fail('Enable browser audio and try again.')})
    }
    const channel=this.channel=pc.createDataChannel('oai-events')
    pc.addTrack(stream.getAudioTracks()[0],stream)
    pc.onconnectionstatechange=()=>{
      if(!this.ending && pc.connectionState==='failed')fail('Voice connection lost.')
    }
    channel.onclose=()=>{if(!this.ending)fail('Voice connection closed.')}
    channel.onopen=()=>{
      if(this.ending)return
      channel.send(JSON.stringify({type:'response.create'}))
      notify('Connected')
    }
    channel.onmessage=ev=>{
      const e=JSON.parse(ev.data)
      this.log.receive(e,performance.now())
      if(this.ending)return
      if(caption.receive(e))show()
      if(e.type==='output_audio_buffer.started'){interrupted=false;this.live.mark()}
      if(e.type==='output_audio_buffer.cleared')interrupted=true
      if(e.type==='output_audio_buffer.stopped'&&!interrupted)this.live.mark()
      if(e.type==='error'||(e.type==='response.done'&&e.response.status==='failed')){
        fail('Voice service returned an error. Check model availability and billing.');return
      }
      if(e.type==='input_audio_buffer.speech_started')notify('Listening')
      if(e.type==='input_audio_buffer.speech_stopped')notify('Thinking')
      if(e.type==='output_audio_buffer.started')notify('Interviewer speaking')
      if(e.type==='output_audio_buffer.stopped')notify('Your turn')
      if(e.type==='response.output_audio_transcript.done')notify(null,e.transcript)
    }
    const offer=await pc.createOffer()
    await pc.setLocalDescription(offer)
    const res=await fetch('/session',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({config,sdp:offer.sdp}),signal})
    if(!res.ok)throw Error(await res.text())
    await pc.setRemoteDescription({type:'answer',sdp:await res.text()})
  }
  mute(value){this.stream?.getAudioTracks().forEach(t=>t.enabled=!value);this.live?.pause(value)}
  silence(){
    this.ending=true
    this.live?.stop()
    this.abort.abort()
    this.audio.muted=true
    this.stream?.getTracks().forEach(t=>t.stop())
    if(this.prosody){this.delivery=this.prosody.stop();this.prosody=null}
  }
  close(){
    this.silence()
    this.channel?.close();this.pc?.close();this.audio.srcObject=null
  }
  async finish(){
    this.silence()
    // Keep the data channel alive briefly for final transcription events.
    const until=Date.now()+5500
    if(this.channel?.readyState==='open'){
      await new Promise(r=>setTimeout(r,450))
      while(this.log.pending()&&Date.now()<until)await new Promise(r=>setTimeout(r,120))
    }
    this.close()
    return {turns:this.log.snapshot(),delivery:this.delivery||null}
  }
}
export class HostedAnalyzer {
  async run(record){
    const {turns,role,level,type,delivery}=record
    const res=await fetch('/analysis',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({turns,role,level,type,delivery})})
    if(!res.ok)throw Error(await res.text())
    return res.json()
  }
}
