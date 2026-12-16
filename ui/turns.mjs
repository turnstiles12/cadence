export class Conversation {
  rows=[]
  items=new Map()
  promptEnd=null
  pending(){return this.rows.some(t=>t.who==='You'&&!t.final)}
  add(id,who){
    if(!this.items.has(id)){
      const row={who,text:''}
      this.items.set(id,row);this.rows.push(row)
    }
    return this.items.get(id)
  }
  receive(e,now){
    const id=e.item_id
    switch(e.type){
      case 'response.output_item.added':
        if(e.item.role==='assistant')this.add(e.item.id,'Interviewer')
        break
      case 'output_audio_buffer.started': this.promptEnd=null;break
      case 'output_audio_buffer.cleared': this.promptEnd=null;break
      case 'output_audio_buffer.stopped': this.promptEnd=now;break
      case 'response.output_audio_transcript.done':
        this.add(id,'Interviewer').text=e.transcript;break
      case 'input_audio_buffer.speech_started':{
        const t=this.add(id,'You')
        t.start=now
        t.wait=this.promptEnd==null?null:Math.max(0,Math.round(now-this.promptEnd))
        this.promptEnd=null
        break
      }
      case 'input_audio_buffer.speech_stopped': this.add(id,'You').end=now;break
      case 'conversation.item.input_audio_transcription.completed':
      case 'conversation.item.input_audio_transcription.failed':
        Object.assign(this.add(id,'You'),{text:e.transcript||'',final:true})
    }
  }
  snapshot(){
    const turns=[]
    for(const t of this.rows){
      if(!t.text.trim()&&t.who==='Interviewer')continue
      const last=turns.at(-1)
      const row={who:t.who,text:t.text.trim(),wait:t.wait??null,start:t.start,end:t.end}
      if(last?.who===row.who && last.text && row.text){
        last.text+=' '+row.text
        last.end=t.end
      }else turns.push(row)
    }
    return turns.map(({start,end,...t})=>({...t,ms:end>start?Math.round(end-start):null}))
  }
}

// Optional non-recording acoustic summaries. No samples leave this component.
export class Prosody {
  values=[]
  start(stream){
    this.ctx=new AudioContext()
    const node=this.ctx.createAnalyser()
    node.fftSize=2048
    this.ctx.createMediaStreamSource(stream).connect(node)
    const buf=new Float32Array(node.fftSize)
    this.timer=setInterval(()=>{
      node.getFloatTimeDomainData(buf)
      const energy=buf.reduce((a,x)=>a+x*x,0)/buf.length
      if(energy<0.00015)return
      let peak=.63, pitch=null
      for(let lag=Math.floor(this.ctx.sampleRate/400);lag<this.ctx.sampleRate/75;lag+=2){
        let cross=0,aa=0,bb=0
        for(let i=0;i<1000;i+=2){const x=buf[i],y=buf[i+lag];cross+=x*y;aa+=x*x;bb+=y*y}
        const corr=cross/Math.sqrt(aa*bb)
        if(corr>peak+.025){peak=corr;pitch=this.ctx.sampleRate/lag}
      }
      if(pitch)this.values.push([pitch,10*Math.log10(energy)])
    },120)
  }
  stop(){
    clearInterval(this.timer);this.ctx?.close()
    if(this.values.length<40)return null
    const range=k=>{
      const v=this.values.map(x=>x[k]).sort((a,b)=>a-b)
      return [v[Math.floor(v.length*.1)],v[Math.floor(v.length*.9)]]
    }
    const [lo,hi]=range(0),[a,b]=range(1)
    return {pitchSpreadSemitones:Math.round(12*Math.log2(hi/lo)),loudnessSpreadDb:Math.round(b-a)}
  }
}

// What the candidate is saying in the current turn, for on-screen captions only (the report uses Conversation).
// Browser speech recognition gives words while speaking. OpenAI transcription is the fallback after each pause.
export class Caption {
  live={final:'',interim:''}
  ids=new Set()
  segments=new Map()
  talking=false
  receive(e){
    switch(e.type){
      case 'output_audio_buffer.started':
        this.talking=true;this.live={final:'',interim:''};this.ids=new Set();this.segments.clear();return true
      case 'output_audio_buffer.stopped':
      case 'output_audio_buffer.cleared': this.talking=false;return false
      case 'input_audio_buffer.speech_started': this.ids.add(e.item_id);return false
      case 'conversation.item.input_audio_transcription.delta':
        if(!this.ids.has(e.item_id))return false
        this.segments.set(e.item_id,(this.segments.get(e.item_id)||'')+(e.delta||''));return true
      case 'conversation.item.input_audio_transcription.completed':
        if(!this.ids.has(e.item_id))return false
        this.segments.set(e.item_id,e.transcript||'');return true
    }
    return false
  }
  // Ignore recognition while the interviewer speaks so speaker echo isn't captioned as the candidate.
  speech(final,interim){
    if(this.talking)return false
    this.live={final,interim};return true
  }
  view(){
    if(this.live.final||this.live.interim)return {...this.live}
    return {final:[...this.segments.values()].map(s=>s.trim()).filter(Boolean).join(' '),interim:''}
  }
}
