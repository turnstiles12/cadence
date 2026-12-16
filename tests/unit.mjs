import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../Cadence-worker.js'
import {prepare,ReportAnalyzer} from '../server/analyze.mjs'
import {Conversation} from '../ui/turns.mjs'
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

const env={OPENAI_API_KEY:'test-only',SITE_PASSWORD:'test-password'}
const base='https://test.invalid'
function send(path,body,cookie='',origin=base){
  return worker.fetch(new Request(base+path,{method:body?'POST':'GET',body,headers:{cookie,origin}}),env)
}
test('login protects studio and both billable routes',async()=>{
  assert.doesNotMatch(await (await send('/')).text(),/RTCPeerConnection/)
  for(const path of ['/analysis','/session'])assert.equal((await send(path,'{}')).status,401)
  assert.equal((await send('/login','password=wrong')).status,401)
  const r=await send('/login','password=test-password')
  const cookie=r.headers.get('set-cookie').split(';')[0]
  assert.match(r.headers.get('set-cookie'),/Secure; HttpOnly/)
  assert.match(await (await send('/',null,cookie)).text(),/RTCPeerConnection/)
  assert.equal((await send('/session','{}',cookie+'x')).status,401)
  assert.equal((await send('/analysis','{}',cookie,'https://evil.invalid')).status,403)
  assert.equal((await send('/session','{}',cookie)).status,400)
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
