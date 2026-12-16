import {authorized,passwordOK,issue,limited} from './auth.mjs'
import {ReportAnalyzer} from './analyze.mjs'
import {OpenAI,ProviderFailure} from './openai.mjs'

function validConfig(c){
  return typeof c?.role==='string'&&c.role.trim().length&&c.role.length<=80&&
    typeof c.context==='string'&&c.context.length<=2400&&['Entry-level','Mid-level','Senior'].includes(c.level)&&
    ['Behavioral','Technical','Mixed'].includes(c.type)&&[5,15,30,45].includes(c.minutes)
}
async function readLimited(req,max){
  const reader=req.body?.getReader()
  let size=0,text=''
  const decoder=new TextDecoder()
  if(!reader)return ''
  while(true){
    const {value,done}=await reader.read()
    if(done)return text+decoder.decode()
    size+=value.byteLength
    if(size>max){await reader.cancel();throw Error('oversize')}
    text+=decoder.decode(value,{stream:true})
  }
}
function login(error){
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cadence · Class access</title>
<style>${STYLES}
body{display:grid;place-items:center;background:radial-gradient(ellipse at 50% 40%,#362878,#141329 78%);padding:28px 18px}
.gate{max-width:420px;width:100%;padding:36px;background:#fff;border-radius:24px;box-shadow:0 20px 120px #0f0b2966}
.gate .logo{margin-bottom:38px}
.gate h1{font-size:31px;letter-spacing:-1px}
.gate input{border:1px solid #cccadd;border-radius:10px;padding:0 14px}
.gate button{width:100%;margin-top:20px;font-size:16px}
.gate .alert:empty{display:none}
</style></head><body><form method="post" action="/login" class="gate"><div class="logo"><span class="mark">${[11,20,30,17,23,10].map(n=>`<i style="height:${n}px"></i>`).join('')}</span><strong>Cadence</strong></div><h1>Interview studio</h1>
<p>Enter your class password to practice a voice interview and get a personal review.</p>
<label for="password">Class password</label><input id="password" type="password" name="password" autocomplete="current-password" required maxlength="200" autofocus>
<p class="alert" role="alert">${error}</p><button class="primary">Enter studio</button></form></body></html>`
}
const cookie=(value,ttl)=>'__Host-cadence='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+ttl
export default {
  async fetch(req,env){
    const {pathname:path,origin}=new URL(req.url)
    const nonce=crypto.randomUUID()
    const headers={'Cache-Control':'private, no-store','Referrer-Policy':'same-origin',
      'X-Content-Type-Options':'nosniff','Permissions-Policy':'microphone=(self), camera=()',
      'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`}
    const reply=(body,status=200,type='text/plain',extra={})=>new Response(body,{status,headers:{...headers,'Content-Type':type+'; charset=utf-8',...extra}})
    const redirect=(session,age)=>reply('',303,'text/plain',{Location:'/','Set-Cookie':cookie(session,age)})
    const ready=!!env.OPENAI_API_KEY
    const tone=env.CLASS_TONE_APPROVED==='true'
    const key=env.SESSION_SECRET||env.OPENAI_API_KEY
    if(req.method==='POST'&&req.headers.get('Origin')!==origin)return reply('Wrong origin',403)
    if(req.method==='GET'&&path==='/'){
      if(!key||!await authorized(req,env))return reply(login(''),200,'text/html')
      return reply(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cadence · Interview studio</title><style>${STYLES}</style></head><body><div id="studio"></div><script type="module" nonce="${nonce}">${CLIENT}
mount(document.getElementById('studio'),{tone:${tone},configured:${ready}})</script></body></html>`,200,'text/html')
    }
    if(req.method!=='POST')return reply('Not found',404)
    if(path==='/logout')return redirect('',0)
    const ip=req.headers.get('CF-Connecting-IP')||'unknown'
    if(path==='/login'){
      if(limited('login'+ip,15))return reply(login('Too many attempts. Wait a minute.'),429,'text/html')
      let password=''
      try{password=new URLSearchParams(await readLimited(req,1200)).get('password')}catch{}
      if(!await passwordOK(password,env))return reply(login('That password didn’t match. Try again.'),401,'text/html')
      if(!key)return reply(login('The host needs to configure the API key before opening the studio.'),503,'text/html')
      return redirect(await issue(env),7200)
    }
    if(!key||!await authorized(req,env))return reply('Your session expired. Sign in again.',401)
    if(!ready)return reply('The host must configure OPENAI_API_KEY.',503)
    if(!['/session','/analysis'].includes(path))return reply('Not found',404)
    if(limited(path+ip,12))return reply('Please wait a minute before retrying.',429)
    let data
    try{data=JSON.parse(await readLimited(req,path==='/session'?40000:180000))}catch{return reply('Invalid or oversized request.',400)}
    const api=new OpenAI(env)
    try{
      if(path==='/session'){
        if(!validConfig(data?.config)||typeof data.sdp!=='string'||!data.sdp.startsWith('v=0'))return reply('Invalid interview settings.',400)
        const {role,level,context,type,minutes}=data.config
        return reply(await api.connect({role,level,context,type,minutes},data.sdp),200,'application/sdp')
      }
      const input=prepare(data,tone)
      if(!input)return reply('No usable transcript or too many turns. Download your transcript to keep it.',400)
      return reply(JSON.stringify(await new ReportAnalyzer(api).run(input)),200,'application/json')
    }catch(error){
      const stage=path==='/session'?'Voice connection':'Interview review'
      if(error instanceof ProviderFailure){
        console.warn(JSON.stringify({stage,status:error.status,code:error.code,param:error.param,requestId:error.requestId}))
        return reply(stage+' · '+error.message,502)
      }
      return reply(stage+(path==='/session'?' failed in the Worker before a valid audio connection was established.':' returned an incomplete report. Retry analysis or download your transcript.'),502)
    }
  }
}
