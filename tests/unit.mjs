import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../Cadence-worker.js'
import {prepare,ReportAnalyzer} from '../server/analyze.mjs'
import {Conversation,Caption} from '../ui/turns.mjs'
import {OpenAI,transcription} from '../server/openai.mjs'

test('transcription options match model families',()=>{
  assert.equal(transcription('gpt-4o-mini-transcribe').language,'en')
  assert.equal(transcription('gpt-4o-mini-transcribe').languages,undefined)
  assert.deepEqual(transcription('gpt-live-transcribe').languages,['en'])
  assert.deepEqual(transcription('gpt-realtime-whisper'),{model:'gpt-realtime-whisper'})
})
test('rejects invalid credentials, model, settings, rate and quota with distinct safe errors',async()=>{
  for(const [status,code,pattern] of [[400,'unknown_parameter',/settings/],[401,'invalid_api_key',/rejected the API key/],
    [403,'access_denied',/Access denied/],[404,'model_not_found',/model name/],
    [429,'insufficient_quota',/spending limits/],[429,'rate_limit_exceeded',/Rate limit/]]){
    const api=new OpenAI(env,async()=>Response.json({error:{code,message:'sk-private',param:'session.audio.input.transcription.languages'}},
      {status,headers:{'x-request-id':'req_unit123'}}))
    await assert.rejects(api.connect({},'v=0'),e=>{
      assert.match(e.message,pattern)
      assert.match(e.message,/req_unit123/)
      assert(!e.message.includes('sk-private'))
      assert.equal(e.status,status)
      return true
    })
  }
})
test('distinguishes network, HTML errors and broken SDP from quota errors',async()=>{
  for(const [request,pattern] of [[async()=>{throw Error('secret')},/provider_unreachable/],
    [async()=>new Response('secret',{status:503}),/HTTP 503/],
    [async()=>new Response('unexpected'),/invalid_sdp_response/]]){
    await assert.rejects(new OpenAI(env,request).connect({},'v=0'),pattern)
  }
})

const env={OPENAI_API_KEY:'test-only',SITE_PASSWORD:'test-password',GOOGLE_CLIENT_ID:'client.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'shh',ALLOWED_EMAIL_DOMAINS:'school.edu'}
const base='https://test.invalid'
function send(path,body,cookie='',origin=base){
  return worker.fetch(new Request(base+path,{method:body?'POST':'GET',body,headers:{cookie,origin},redirect:'manual'}),env)
}
const cookies=r=>r.headers.getSetCookie().map(c=>c.split(';')[0]).filter(c=>!c.endsWith('='))
const idToken=claims=>'h.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.s'
async function googleLogin(claims){
  const gate=cookies(await send('/login','password=test-password'))[0]
  const start=await send('/auth/google',null,gate)
  const url=new URL(start.headers.get('location'))
  const oauth=cookies(start)[0]
  const original=globalThis.fetch
  let form
  globalThis.fetch=async(u,init)=>{
    assert.equal(u,'https://oauth2.googleapis.com/token');form=init.body
    return Response.json({id_token:idToken({iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,exp:Date.now()/1000+300,
      email_verified:true,nonce:url.searchParams.get('nonce'),...claims})})
  }
  try{
    const r=await send('/auth/google/callback?code=abc&state='+url.searchParams.get('state'),null,gate+'; '+oauth)
    return {r,url,gate,form}
  }finally{globalThis.fetch=original}
}
test('password then Google sign-in protects studio and both billable routes',async()=>{
  assert.doesNotMatch(await (await send('/')).text(),/RTCPeerConnection/)
  for(const path of ['/analysis','/session'])assert.equal((await send(path,'{}')).status,401)
  assert.equal((await send('/login','password=wrong')).status,401)
  assert.equal((await send('/auth/google')).headers.get('location'),'/')
  const r=await send('/login','password=test-password')
  assert.match(r.headers.get('set-cookie'),/__Host-cadence-gate=.*Secure; HttpOnly; SameSite=Lax/)
  const gate=cookies(r)[0]
  const page=await (await send('/',null,gate)).text()
  assert.match(page,/Sign in with Google/);assert.doesNotMatch(page,/RTCPeerConnection/)
  for(const path of ['/analysis','/session'])assert.equal((await send(path,'{}',gate)).status,401)

  const {r:done,url,form}=await googleLogin({email:'Student@School.edu'})
  assert.equal(url.origin+url.pathname,'https://accounts.google.com/o/oauth2/v2/auth')
  assert.equal(url.searchParams.get('redirect_uri'),base+'/auth/google/callback')
  assert.equal(form.get('client_secret'),'shh')
  assert.equal(done.status,303)
  const session=cookies(done).find(c=>c.startsWith('__Host-cadence='))
  assert(session)
  const studio=await (await send('/',null,session)).text()
  assert.match(studio,/RTCPeerConnection/);assert.match(studio,/student@school\.edu/)
  assert.equal((await send('/session','{}',session+'x')).status,401)
  assert.equal((await send('/analysis','{}',session,'https://evil.invalid')).status,403)
  assert.equal((await send('/session','{}',session)).status,400)
})
test('Google callback rejects wrong state, domain, nonce and unverified email',async()=>{
  assert.match(await (await googleLogin({email:'x@gmail.com'})).r.text(),/isn’t allowed/)
  assert.match(await (await googleLogin({email:'x@school.edu',email_verified:false})).r.text(),/isn’t allowed/)
  assert.match(await (await googleLogin({email:'x@school.edu',nonce:'other'})).r.text(),/isn’t allowed/)
  assert.match(await (await googleLogin({email:'x@school.edu',aud:'someone-else'})).r.text(),/isn’t allowed/)
  const gate=cookies(await send('/login','password=test-password'))[0]
  const start=await send('/auth/google',null,gate)
  const bad=await send('/auth/google/callback?code=abc&state=forged',null,gate+'; '+cookies(start)[0])
  assert.equal(bad.status,400);assert.match(await bad.text(),/expired/)
  assert.match(await (await send('/auth/google/callback?error=access_denied',null,gate)).text(),/cancelled/)
})
test('captions show the current answer and ignore speech during the interviewer turn',()=>{
  const c=new Caption()
  c.receive({type:'input_audio_buffer.speech_started',item_id:'a'})
  c.receive({type:'conversation.item.input_audio_transcription.delta',item_id:'a',delta:'I led '})
  assert.equal(c.view().final,'I led')
  assert(c.speech('I led the','migration'))
  assert.deepEqual(c.view(),{final:'I led the',interim:'migration'})
  c.receive({type:'output_audio_buffer.started'})
  assert.equal(c.view().final,'')
  assert(!c.speech('echo of the interviewer',''))
  c.receive({type:'conversation.item.input_audio_transcription.completed',item_id:'a',transcript:'late text'})
  assert.equal(c.view().final,'')
  c.receive({type:'output_audio_buffer.stopped'})
  c.receive({type:'input_audio_buffer.speech_started',item_id:'b'})
  c.receive({type:'conversation.item.input_audio_transcription.completed',item_id:'b',transcript:'Second answer.'})
  assert.equal(c.view().final,'Second answer.')
})
test('out of order transcript events preserve conversation and pause',()=>{
  const c=new Conversation()
  c.receive({type:'response.output_item.added',item:{id:'p',role:'assistant'}},1)
  c.receive({type:'output_audio_buffer.stopped'},2000)
  c.receive({type:'input_audio_buffer.speech_started',item_id:'a'},7200)
  c.receive({type:'input_audio_buffer.speech_stopped',item_id:'a'},18700)
  c.receive({type:'response.output_audio_transcript.done',item_id:'p',transcript:'Why?'},20000)
  assert(c.pending())
  c.receive({type:'response.output_audio_transcript.done',item_id:'q',transcript:'And then?'},21000)
  c.receive({type:'conversation.item.input_audio_transcription.completed',item_id:'a',transcript:'Um I like testing.'},22222)
  const turns=c.snapshot()
  assert.equal(turns[1].wait,5200)
  assert.equal(turns[1].ms,11500)
  assert.equal(turns[2].text,'And then?')
  assert(!c.pending())
})
const sample={role:'Engineer',level:'Senior',type:'Mixed',turns:[
  {who:'Interviewer',text:'What do you like?'},{who:'You',text:'Um I like code. Uh, like, writing it.',ms:6200,wait:4000}],
  delivery:{pitchSpreadSemitones:4,loudnessSpreadDb:12}}
test('class vote controls prosody and metrics use candidate text only',()=>{
  assert.equal(prepare(sample,false).delivery,null)
  assert.deepEqual(prepare(sample,true).delivery,sample.delivery)
  const a=prepare(sample,false).answers[0]
  assert.equal(a.um,2);assert.equal(a.like,2);assert.equal(a.words,8);assert.equal(a.pause,4)
  assert.equal(prepare({...sample,turns:[]},true),null)
})
test('analyzer checks coverage and excludes delivery unless approved',async()=>{
  const gateway={structured:async()=>({notes:[{id:1,impression:'specific',focus:'focused',fillerLikes:1}],fixes:['a','b','c'],delivery:'tone'})}
  const review=new ReportAnalyzer(gateway)
  const report=await review.run(prepare(sample,false))
  assert.equal(report.notes[0].fillerLikes,1)
  assert.equal(report.delivery,undefined)
  assert.equal((await review.run(prepare(sample,true))).delivery,'tone')
  await assert.rejects(new ReportAnalyzer({structured:async()=>({notes:[]})}).run(prepare(sample,false)))
})
test('default request calls global fetch unbound, as Workers require',async()=>{
  const original=globalThis.fetch
  globalThis.fetch=function(url){
    if(this!==undefined&&this!==globalThis)throw new TypeError('Illegal invocation')
    return Promise.resolve(new Response('v=0 answer'))
  }
  try{assert.equal(await new OpenAI({OPENAI_API_KEY:'k'}).connect({},'v=0'),'v=0 answer')}
  finally{globalThis.fetch=original}
})
