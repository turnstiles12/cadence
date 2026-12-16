const {chromium}=require('playwright')
const assert=require('node:assert/strict')
;(async()=>{
 const worker=(await import('../Cadence-worker.js')).default
 const env={OPENAI_API_KEY:'not-a-real-key',SITE_PASSWORD:process.env.TEST_CLASS_PASSWORD?undefined:'test',GOOGLE_CLIENT_ID:'client.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'not-a-real-secret'}
 const password=process.env.TEST_CLASS_PASSWORD||'test'
 const errors=[]
 let calls=0,reviews=0,nonce=''
 global.fetch=async(url,opts)=>{
   if(url==='https://oauth2.googleapis.com/token'){
     const claims={iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,exp:Date.now()/1000+300,email:'student@example.com',email_verified:true,nonce}
     return Response.json({id_token:'h.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.s'})
   }
   if(url.endsWith('realtime/calls')){
     calls++
     const session=JSON.parse(opts.body.get('session'))
     assert.equal(session.audio.input.turn_detection.type,'semantic_vad')
     assert.equal(session.model,'gpt-realtime-mini')
     assert.equal(session.audio.input.transcription.language,'en')
     assert(!('languages' in session.audio.input.transcription))
     if(calls===1)return Response.json({error:{code:'invalid_api_key',message:'private-key-details'}},{status:401})
     return new Response('v=0\r\ns=mock-answer\r\n')
   }
   assert(url.endsWith('responses'))
   reviews++
   const params=JSON.parse(opts.body)
   const answer=JSON.parse(params.input).answers[0]
   assert.equal(answer.answer,'Um, I like testing.')
   const report={fixes:['Give an example.','Explain your role.','Name an outcome.'],notes:[{id:1,impression:'Your interest came through.',focus:'Develop your point.',fillerLikes:0}]}
   return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify(report)}]}]})
 }
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
   const p=await browser.newPage({viewport:{width:390,height:844}})
   p.setDefaultTimeout(20000)
   p.on('pageerror',e=>errors.push(e.message))
   await p.route('https://cadence.test/**',async route=>{
     const r=route.request()
     const headers=await r.allHeaders()
     const res=await worker.fetch(new Request(r.url(),{method:r.method(),headers,body:r.postData()||undefined}),env)
     const out={}
     for(const [k,v] of res.headers)out[k]=k in out?out[k]+'\n'+v:v
     // Stand-in for Google's consent screen: approve at once and return to the callback.
     if(out.location?.startsWith('https://accounts.google.com/')){
       const q=new URL(out.location).searchParams
       assert.equal(q.get('client_id'),env.GOOGLE_CLIENT_ID)
       nonce=q.get('nonce')
       out.location=q.get('redirect_uri')+'?code=test-code&state='+q.get('state')
     }
     await route.fulfill({status:res.status,headers:out,body:await res.text()})
   })
   await p.addInitScript(()=>{
     if(!navigator.mediaDevices)return
     const track={stop(){window.stopped=true}}
     // Deterministic stand-in for the browser's speech recognizer.
     window.webkitSpeechRecognition=window.SpeechRecognition=class{start(){window.recognizer=this}abort(){}}
     Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>({getTracks:()=>[track],getAudioTracks:()=>[track]})})
     window.RTCPeerConnection=class{
       addTrack(){}
       createDataChannel(){this.channel={close(){},send(){}};return this.channel}
       async createOffer(){return {sdp:'v=0'}}
       async setLocalDescription(){}
       async setRemoteDescription(){
         this.channel.onopen()
         const emit=(type,payload={})=>this.channel.onmessage({data:JSON.stringify({type,...payload})})
         emit('response.output_audio_transcript.done',{item_id:'p',transcript:'Why this role?'})
         emit('output_audio_buffer.stopped')
         emit('input_audio_buffer.speech_started',{item_id:'a'})
         const result=(text,isFinal)=>Object.assign([{transcript:text}],{isFinal})
         window.recognizer.onresult({results:[result('Um, I like',true),result(' testing',false)]})
         emit('input_audio_buffer.speech_stopped',{item_id:'a'})
         emit('conversation.item.input_audio_transcription.completed',{item_id:'a',transcript:'Um, I like testing.'})
         window.paused=true
       }
       close(){}
     }
   })
   await p.goto('https://cadence.test/')
   await p.fill('#password','wrong');await p.click('button')
   await p.getByText(/didn’t match/).waitFor()
   await p.fill('#password',password);await p.click('button')
   await p.getByText('Sign in with Google').waitFor()
   assert.equal(await p.locator('#start').count(),0)
   await p.click('#google')
   await p.waitForSelector('#start')
   assert.equal(await p.locator('.account').textContent(),'student@example.com')
   await p.click('#start')
   assert.equal(await p.locator('#tone').count(),0)
   await p.click('#begin')
   await p.getByText(/OpenAI HTTP 401/).waitFor()
   assert(!((await p.innerText('body')).includes('private-key-details')))
   assert(await p.evaluate(()=>window.stopped))
   await p.click('#start');await p.click('#begin')
   await p.getByText('Why this role?').waitFor()
   assert.equal(await p.innerText('#caption'),'Um, I like testing')
   assert.equal(await p.innerText('#caption .interim'),'testing')
   assert.equal(await p.locator('canvas.wave').count(),1)
   await p.click('#mute');await p.click('#mute')
   assert.equal(reviews,0)
   await p.click('#end')
   await p.getByText('Your interest came through.').waitFor()
   assert.equal(reviews,1);assert.equal(calls,2)
   assert(await p.evaluate(()=>window.stopped&&localStorage.length===0))
   assert(await p.evaluate(()=>document.documentElement.scrollWidth<=390))
   assert.equal(await p.locator('li').count(),3)
   await p.click('#save');await p.click('#History');await p.click('#row0')
   await p.getByText('Your interest came through.').waitFor()
   await p.click('#logout');await p.waitForSelector('#password')
   await p.goto('https://cadence.test/');await p.waitForSelector('#password')
   assert.deepEqual(errors,[])
   console.log('Mobile Chrome flow passed. Realtime audio and model responses simulated.')
 }catch(e){console.error(errors);throw e}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
