import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../Cadence-worker.js'
import {prepare,ReportAnalyzer} from '../server/analyze.mjs'
import {Conversation} from '../ui/turns.mjs'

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
