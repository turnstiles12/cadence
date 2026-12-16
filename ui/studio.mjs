import {defaults,DeviceHistory,clock} from './domain.mjs'
import {HostedVoice,HostedAnalyzer} from './voice.mjs'
import {icons} from './icons.mjs'
import {paint} from './orb.mjs'
import {MicWave} from './wave.mjs'
const esc=s=>String(s).replace(/[&<>"']/g,x=>'&#'+x.charCodeAt(0)+';')
const icon=(k,n=18)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[k]}</svg>`
const orb='<canvas class="orb" aria-hidden="true"></canvas>'
export function mount(root, services={}){
  const {history=new DeviceHistory(),voice=()=>new HostedVoice(),analyzer=new HostedAnalyzer()}=services
  let cfg={...defaults}, call,record, timer,active=false,cleanup=()=>{},selected='Practice',started,notice=''
  const $=id=>root.querySelector('#'+id)
  root.innerHTML=`<header><div class="bar"><strong class="logo"><span class="mark">${[11,20,30,17,23,10].map(n=>`<i style="height:${n}px"></i>`).join('')}</span>Cadence</strong>
    <nav>${['Practice','History'].map((x,i)=>`<button id="${x}">${icon(i?'History':'Mic',17)}${x}</button>`).join('')}</nav>
    <button id="audio" class="outline">${icon('Headphones',17)}Audio check</button>${services.email?`<span class="account" title="${esc(services.email)}">${esc(services.email)}</span>`:''}<form method="post" action="/logout"><button id="logout">Sign out</button></form></div></header>
    <main></main><dialog></dialog>`
  const main=root.querySelector('main'),dialog=root.querySelector('dialog')
  function page(html){
    window.speechSynthesis?.cancel()
    main.innerHTML=html;window.scrollTo(0,0)
    for(const name of ['Practice','History']){$(name).classList.toggle('on',selected===name);$(name).disabled=active}
    $('audio').disabled=active;$('logout').disabled=active
    main.querySelectorAll('canvas.orb').forEach(paint)
  }
  function modal(title,content){
    window.speechSynthesis?.cancel()
    dialog.innerHTML=`<div class="between"><h2>${title}</h2><button id="close" aria-label="Close">${icon('X')}</button></div>${content}`
    $('close').onclick=()=>dialog.close()
    dialog.showModal()
  }
  dialog.onclose=()=>{if(active)return;cleanup();cleanup=()=>{};window.speechSynthesis?.cancel()}

  $('audio').onclick=()=>{
    modal('Audio check',`<p>Play a sample and test your microphone level. This check doesn’t record anything.</p><button class="outline" id="sample">${icon('Volume2')}Test speaker</button><p id="sound"></p><button class="primary" id="test">${icon('Mic')}Test microphone</button><meter min="0" max="1" value="0" id="level"></meter><p id="result" role="status"></p>`)
    $('sample').onclick=()=>{if(window.speechSynthesis)window.speechSynthesis.speak(new SpeechSynthesisUtterance('Can you hear this audio sample?'));else $('sound').textContent='Device sample unavailable.'}
    $('test').onclick=async()=>{
      const target=$('result');$('test').disabled=true
      let stream,ctx,frame
      cleanup=()=>{stream?.getTracks().forEach(t=>t.stop());ctx?.close();cancelAnimationFrame(frame)}
      try{
        stream=await navigator.mediaDevices.getUserMedia({audio:true})
        if(!dialog.open||!target.isConnected){stream.getTracks().forEach(t=>t.stop());return}
        ctx=new AudioContext()
        const meter=ctx.createAnalyser();ctx.createMediaStreamSource(stream).connect(meter)
        const data=new Uint8Array(meter.fftSize)
        target.textContent='Speak to see your level. Close to stop.'
        const tick=()=>{meter.getByteTimeDomainData(data);$('level').value=Math.max(...data.map(n=>Math.abs(n-128)))/75;frame=requestAnimationFrame(tick)}
        tick()
      }catch{cleanup();target.textContent='Could not access the microphone. Check site permissions.'}
    }
  }

  function setup(){
    selected='Practice'
    const group=(key,label,items,images=[])=>`<fieldset><legend>${label}</legend><div class="options ${images.length?'tiles':''}">${items.map((x,i)=>`<button data-key="${key}" data-value="${x}" aria-pressed="${cfg[key]===x}">${images[i]?icon(images[i],22):''}${x}${key==='minutes'?' min':''}</button>`).join('')}</div></fieldset>`
    page(`<h1>Interview studio</h1><p class="sub">Talk naturally with your AI interviewer. Get a private report when you finish.</p>
    <div class="grid"><section class="card setup"><h2>${icon('SlidersHorizontal',20)}Session setup</h2>
    <label for="role">Target role</label><div class="field">${icon('BriefcaseBusiness')}<input id="role" maxlength="80" value="${esc(cfg.role)}" placeholder="e.g. Product Manager"></div>
    ${group('type','Interview type',['Behavioral','Technical','Mixed'],['MessageCircle','CodeXml','Layers'])}
    ${group('level','Experience level',['Entry-level','Mid-level','Senior'])}
    ${group('minutes','Duration',[5,15,30,45])}
    <details ${cfg.context?'open':''}><summary>${icon('Plus',17)} Add job description <span>(optional)</span></summary><textarea id="context" maxlength="2400" placeholder="Paste the job requirements here" aria-label="Job description">${esc(cfg.context)}</textarea></details></section>
    <section class="stage"><div class="between"><span class="status"><i></i>Live voice</span><span class="source">OpenAI Realtime</span></div>
    ${orb}<h2 id="summary"></h2><div id="meta"></div>
    <button class="start" id="start">${icon('Mic',19)} Start interview</button>
    <small>${icon('Lock',14)}History is off until you save a session</small></section></div><p class="alert" role="alert" id="notice">${esc(notice)}</p>`)
    const sync=()=>{$('summary').textContent=cfg.type+' interview';$('meta').innerHTML=icon('Clock',16)+cfg.minutes+' min <b>·</b> '+cfg.level;$('start').disabled=!cfg.role.trim()||services.configured===false}
    sync()
    if(services.configured===false){
      $('notice').textContent='Voice API disconnected. The host must set OPENAI_API_KEY in the server secrets.'
      $('start').disabled=true
    }
    $('role').oninput=e=>{cfg.role=e.target.value;sync()}
    $('context').oninput=e=>cfg.context=e.target.value
    for(const b of main.querySelectorAll('[data-key]'))b.onclick=()=>{
      const {key,value}=b.dataset;cfg[key]=key==='minutes'?Number(value):value
      for(const el of b.parentNode.children)el.setAttribute('aria-pressed',el===b)
      sync()
    if(services.configured===false){
      $('notice').textContent='Voice API disconnected. The host must set OPENAI_API_KEY in the server secrets.'
      $('start').disabled=true
    }
    }
$('start').onclick=()=>{
      modal('Start a live interview?',`<p>Allow your microphone, then speak naturally. Your interviewer will listen, pause and follow up. Use headphones if possible.</p><p>OpenAI processes your audio and job details. Live captions use your browser’s speech recognition, which may send audio to your browser’s maker (Google in Chrome, Microsoft in Edge). Captions only appear on screen; your report uses OpenAI’s transcript.</p><p> When you end the interview, a separate AI coach receives the transcript and timing. Cadence doesn’t save audio.</p>${services.tone?'<label class="opt"><input type="checkbox" id="tone"> Include vocal delivery and tone using pitch and volume estimates</label>':''}<button class="primary" id="begin">Connect microphone</button>`)
      $('begin').onclick=()=>{const tone=!!$('tone')?.checked;dialog.close();begin(tone)}
    }
  }
  $('Practice').onclick=setup
  async function begin(tone){
    active=true;notice=''
    const current=call=voice()
    const wave=new MicWave()
    let muted=false,connected=false
    record={id:crypto.randomUUID(),role:cfg.role.trim(),level:cfg.level,type:cfg.type,date:Date.now()}
    page(`<div class="between"><h2>${esc(record.role)} · ${cfg.type}</h2><span id="time">${clock(cfg.minutes*60)}</span></div>
    <section class="stage room"><div class="status" role="status" id="state">Connecting microphone…</div>${orb}<h2 id="prompt">Your interviewer will speak first.</h2>
    <div class="you" id="you"><div class="who"><i></i><span id="who">You</span></div><canvas class="wave" id="wave" aria-hidden="true"></canvas>
    <p id="caption" data-placeholder="Your words will appear here as you speak."></p></div>
    <div class="controls"><button id="mute" disabled>${icon('Mic')}Mute</button><button id="end">End interview</button></div></section>
    <p id="hint">Speak naturally. You can interrupt or pause to think. Review your answers after the call.</p>`)
    const deadline=setTimeout(()=>fail('Could not connect to the interviewer. Check your network and microphone.'),35000)
    const tick=()=>{
      const left=Math.max(0,cfg.minutes*60-Math.floor((Date.now()-started)/1000))
      $('time').textContent=clock(left)
      if(!left)end()
    }
    function update(state,prompt){
      if(call!==current||current.ending)return
      if(state==='Connected'){
        clearTimeout(deadline)
        started=Date.now();connected=true;timer=setInterval(tick,500)
        $('mute').disabled=false
      }
      if(state){
        $('state').textContent=muted?'Microphone muted':state
        main.querySelector('canvas.orb').classList.toggle('talk',state==='Interviewer speaking')
      }
      if(prompt)$('prompt').textContent=prompt
    }
    const speaking=on=>{
      if(call!==current||current.ending)return
      on=on&&!muted
      $('you').classList.toggle('speaking',on);$('who').textContent=on?'You · speaking':muted?'You · muted':'You'
    }
    const hooks={
      stream:s=>{try{wave.start(s,$('wave'),speaking)}catch{}},
      live:ok=>{if(!ok)$('caption').dataset.placeholder='Your words will appear here after each pause.'},
      caption:({final,interim})=>{
        if(call!==current||current.ending)return
        const el=$('caption')
        if(!final&&!interim){el.replaceChildren();return}
        const tail=document.createElement('span');tail.className='interim';tail.textContent=interim
        el.replaceChildren(document.createTextNode(final+(final&&interim?' ':'')),tail)
        el.scrollTop=el.scrollHeight
      }
    }
    $('mute').onclick=()=>{
      muted=!muted;current.mute(muted);speaking(false)
      $('mute').textContent=muted?'Unmute':'Mute'
      update('Listening')
    }
    $('end').onclick=()=>end()
    const fail=msg=>end(msg)
    async function end(error=''){
      if(current!==call)return
      call=null
      clearInterval(timer);clearTimeout(deadline);wave.stop()
      if(!connected){
        current.close();active=false;notice=error;setup();return
      }
      record.elapsed=Math.floor((Date.now()-started)/1000)
      const final=current.finish()
      page('<section class="card"><h2>Interview ended</h2><p role="status">Microphone off. Finishing the transcript…</p></section>')
      Object.assign(record,await final)
      record.issue=error
      if(record.turns.some(t=>t.who==='You'&&t.text))await analyze(record)
      else{active=false;review(record,false,'No complete answers were captured. Check your microphone and transcription settings.')}
    }
    try{await current.start(cfg,tone,update,fail,hooks)}
    catch(e){fail(e.name==='NotAllowedError'?'Microphone blocked. Allow microphone access in your browser and try again.':e.message)}
  }
  async function analyze(r){
    active=true
    page('<section class="card"><h2>Preparing your report</h2><p role="status">Your interview has ended. The coach is reviewing each answer for focus, clarity and impact…</p></section>')
    let issue=''
    try{r.report=await analyzer.run(r)}catch(e){issue='Analysis unavailable. '+e.message}
    active=false;review(r,false,issue)
  }
  function notes(report){
    const total=k=>report.notes.reduce((a,n)=>a+n[k],0)
    const pauses=report.notes.filter(n=>n.pause>=4).length
    return `<div class="measures">${[[report.notes.length,'Answers'],[total('um'),'Um, uh & similar'],[total('fillerLikes'),'Filler “like”'],[pauses,'Pauses of 4s+']].map(([n,label])=>`<div><strong>${n}</strong>${label}</div>`).join('')}</div>
    <section class="card"><h2>Three things to work on</h2><ol>${report.fixes.map(f=>`<li>${esc(f)}</li>`).join('')}</ol>${report.delivery?`<h2>Vocal delivery & tone</h2><p>${esc(report.delivery)}</p>`:''}</section>
    <section class="card"><h2>How each answer landed</h2><p>Filler counts are estimates. Transcription may omit words. Pauses use approximate audio timing. Four seconds is a review cue, not a penalty.</p>
    ${report.notes.map(n=>`<article><h3>${n.id}. ${esc(n.question||'Question unavailable')}</h3>
    <div class="facts">${n.words} words · ${n.seconds==null?'Length unavailable':n.seconds+'s answer'} · ${n.pause==null?'Pause unavailable':(n.pause>=4?'Long pause · ':'')+n.pause+'s before answering'} · ${n.um} um/uh · ${n.fillerLikes} filler “like”</div>
    <p>${esc(n.impression)}</p><p><strong>Focus and length</strong> — ${esc(n.focus)}</p></article>`).join('')}</section>`
  }
  function review(r,saved,issue=''){
    const retry=!r.report&&r.turns.some(t=>t.who==='You'&&t.text)
    page(`<div class="between"><h1>Interview report</h1><button class="outline" id="again">${icon('RotateCcw')} New interview</button></div>
    <p>${esc(r.role)} · ${esc(r.type)} · ${clock(r.elapsed)}</p>
    <p class="alert" role="alert">${esc([r.issue,issue,r.turns.some(t=>!t.text)?'Some speech was not transcribed and is excluded from the report.':''].filter(Boolean).join(' '))}</p>
    <div class="controls"><button class="primary" id="save">${saved?'Saved on device':'Save on device'}</button>
    <button id="download">${icon('Download')} Download</button>${retry?'<button class="outline" id="retry">Retry analysis</button>':''}</div>
    <p class="privacy">Only save on a private device. Anyone using this browser profile can see saved reviews.</p>
    ${r.report?notes(r.report):''}
    <section class="card"><h2>Transcript</h2>${r.turns.map(t=>`<h3>${esc(t.who)}</h3><p class="turn">${esc(t.text||'[Transcript unavailable]')}</p>`).join('')||'<p>No speech captured.</p>'}</section>`)
    $('again').onclick=setup
    if(retry)$('retry').onclick=()=>analyze(r)
    $('save').disabled=saved
    $('save').onclick=()=>{try{history.save(r);$('save').textContent='Saved on device';$('save').disabled=true}catch{$('save').textContent='Storage unavailable'}}
    $('download').onclick=()=>{
      const a=document.createElement('a')
      const text=[r.role,r.type,...Array.from(main.querySelectorAll('.measures,.card'),e=>e.innerText)].join('\n\n')
      a.href=URL.createObjectURL(new Blob([text],{type:'text/plain'}));a.download='Cadence-review.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
    }
  }

  function past(){
    selected='History';const records=history.list()
    page(`<h1>History</h1><p class="sub">Up to 25 sessions saved on this device.</p><section class="card">${records.map((r,i)=>`<div class="between row"><button id="row${i}">${esc(r.role)} · ${esc(r.type)} · ${new Date(r.date).toLocaleDateString()}</button><button aria-label="Delete session" id="del${i}">${icon('Trash2')}</button></div>`).join('')||'<h2>No saved sessions yet</h2><p>Choose Save on device after an interview to keep your review here.</p><button id="new" class="primary">Start practicing</button>'}</section>`)
    if($('new'))$('new').onclick=setup
    records.forEach((r,i)=>{
      $('row'+i).onclick=()=>review(r,true)
      $('del'+i).onclick=()=>{if(confirm('Delete this saved session?')){history.remove(r.id);past()}}
    })
  }
  $('History').onclick=past
  setup()

  window.addEventListener('pagehide',()=>{call?.close();clearInterval(timer);cleanup()})
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
}
