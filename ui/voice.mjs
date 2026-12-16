import {Conversation,Prosody} from './turns.mjs'

export class HostedVoice {
  log=new Conversation()
  abort=new AbortController()
  audio=new Audio()
  async start(config,delivery,notify,fail){
    this.audio.autoplay=true
    this.audio.playsInline=true
    const signal=this.abort.signal
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})
    if(signal.aborted){stream.getTracks().forEach(t=>t.stop());return}
    this.stream=stream
    if(delivery){this.prosody=new Prosody();this.prosody.start(stream)}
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
  mute(value){this.stream?.getAudioTracks().forEach(t=>t.enabled=!value)}
  silence(){
    this.ending=true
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
