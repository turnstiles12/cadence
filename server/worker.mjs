import {authorized,passwordOK,seal,unseal,limited} from './auth.mjs'
import {googleReady,googleAuthorizeUrl,googleExchange,googleEmail} from './google.mjs'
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
const googleMark='<svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'
function gate(body){
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cadence · Class access</title>
<style>${STYLES}
body{display:grid;place-items:center;background:radial-gradient(ellipse at 50% 40%,#362878,#141329 78%);padding:28px 18px}
.gate{max-width:420px;width:100%;padding:36px;background:#fff;border-radius:24px;box-shadow:0 20px 120px #0f0b2966}
.gate .logo{margin-bottom:38px}
.gate h1{font-size:31px;letter-spacing:-1px}
.gate input{border:1px solid #cccadd;border-radius:10px;padding:0 14px}
.gate .primary{width:100%;margin-top:20px;font-size:16px}
.gate .alert:empty{display:none}
.steps{display:flex;gap:8px;margin:0 0 18px;font-size:12px;font-weight:600;color:#8a8ca0;letter-spacing:.04em;text-transform:uppercase}
.steps span{flex:1;padding-top:8px;border-top:3px solid #e3e1f0}.steps .on{color:var(--purple);border-color:var(--purple)}
.google{display:flex;align-items:center;justify-content:center;gap:12px;width:100%;height:50px;margin-top:22px;border:1px solid #cfd2dc;border-radius:12px;color:#1f1f1f;font-weight:600;text-decoration:none;font-size:15px;transition:.16s}
.google:hover{background:#f6f7fb;border-color:#a9adc0}.google:focus-visible{outline:3px solid #a094ff;outline-offset:3px}
.gate form button.link{margin:18px auto 0;display:flex;color:#6b6e84;font-weight:500;font-size:13px}
</style></head><body><div class="gate"><div class="logo"><span class="mark">${[11,20,30,17,23,10].map(n=>`<i style="height:${n}px"></i>`).join('')}</span><strong>Cadence</strong></div>${body}</div></body></html>`
}
const esc=s=>String(s).replace(/[&<>"']/g,x=>'&#'+x.charCodeAt(0)+';')
function login(error){
  return gate(`<div class="steps"><span class="on">1 · Class password</span><span>2 · Google account</span></div><h1>Interview studio</h1>
<p>Enter your class password to practice a voice interview and get a personal review.</p>
<form method="post" action="/login"><label for="password">Class password</label><input id="password" type="password" name="password" autocomplete="current-password" required maxlength="200" autofocus>
<p class="alert" role="alert">${esc(error)}</p><button class="primary">Continue</button></form>`)
}
function googleStep(error){
  return gate(`<div class="steps"><span class="on">1 · Class password</span><span class="on">2 · Google account</span></div><h1>Sign in to continue</h1>
<p>Password accepted. Now sign in with your Google account so your sessions are tied to you.</p>
<a class="google" id="google" href="/auth/google">${googleMark}Sign in with Google</a>
<p class="alert" role="alert">${esc(error)}</p>
<form method="post" action="/logout"><button class="link">Start over</button></form>`)
}
const cookie=(name,value,ttl)=>name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+ttl
const SESSION='__Host-cadence',GATE='__Host-cadence-gate',OAUTH='__Host-cadence-oauth'
export default {
  async fetch(req,env){
    const {pathname:path,origin}=new URL(req.url)
    const nonce=crypto.randomUUID()
    const headers={'Cache-Control':'private, no-store','Referrer-Policy':'same-origin',
      'X-Content-Type-Options':'nosniff','Permissions-Policy':'microphone=(self), camera=()',
      'Content-Security-Policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; media-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`}
    const reply=(body,status=200,type='text/plain',extra={})=>new Response(body,{status,headers:{...headers,'Content-Type':type+'; charset=utf-8',...extra}})
    // A response carrying several Set-Cookie headers, redirecting to location.
    const go=(location,cookies=[])=>{
      const h=new Headers({...headers,'Content-Type':'text/plain; charset=utf-8',Location:location})
      for(const c of cookies)h.append('Set-Cookie',c)
      return new Response('',{status:303,headers:h})
    }
    const clear=name=>cookie(name,'',0)
    const ready=!!env.OPENAI_API_KEY
    const tone=env.CLASS_TONE_APPROVED==='true'
    const key=env.SESSION_SECRET||env.OPENAI_API_KEY
    const redirectUri=origin+'/auth/google/callback'
    if(req.method==='POST'&&req.headers.get('Origin')!==origin)return reply('Wrong origin',403)
    if(req.method==='GET'&&path==='/'){
      const user=key&&await authorized(req,env)
      if(!user)return reply(key&&await unseal(req,GATE,'gate',env)?googleStep(''):login(''),200,'text/html')
      const boot=JSON.stringify({tone,configured:ready,email:user.email}).replace(/</g,'\\u003c')
      return reply(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cadence · Interview studio</title><style>${STYLES}</style></head><body><div id="studio"></div><script type="module" nonce="${nonce}">${CLIENT}
mount(document.getElementById('studio'),${boot})</script></body></html>`,200,'text/html')
    }
    const ip=req.headers.get('CF-Connecting-IP')||'unknown'
    if(req.method==='GET'&&path==='/auth/google'){
      if(!key||!await unseal(req,GATE,'gate',env))return go('/')
      if(!googleReady(env))return reply(googleStep('Google sign-in isn’t set up yet. The host must configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.'),503,'text/html')
      if(limited('oauth'+ip,20))return reply(googleStep('Too many attempts. Wait a minute.'),429,'text/html')
      const state=crypto.randomUUID(),oauthNonce=crypto.randomUUID()
      return go(googleAuthorizeUrl(env,redirectUri,state,oauthNonce),[cookie(OAUTH,await seal('oauth',{state,nonce:oauthNonce},600,env),600)])
    }
    if(req.method==='GET'&&path==='/auth/google/callback'){
      if(!key||!await unseal(req,GATE,'gate',env))return go('/',[clear(OAUTH)])
      const q=new URL(req.url).searchParams
      const handshake=await unseal(req,OAUTH,'oauth',env)
      const fail=msg=>new Response(googleStep(msg),{status:400,headers:(()=>{const h=new Headers({...headers,'Content-Type':'text/html; charset=utf-8'});h.append('Set-Cookie',clear(OAUTH));return h})()})
      if(q.get('error'))return fail('Google sign-in was cancelled. Try again.')
      if(!handshake||!q.get('code')||q.get('state')!==handshake.state)return fail('That sign-in link expired. Try again.')
      if(!googleReady(env))return fail('Google sign-in isn’t set up yet.')
      if(limited('oauth'+ip,20))return fail('Too many attempts. Wait a minute.')
      let email=''
      try{email=googleEmail(await googleExchange(env,q.get('code'),redirectUri),env,handshake.nonce)}
      catch(error){
        console.warn(JSON.stringify({stage:'google',error:String(error?.message||error).slice(0,200)}))
        return fail('Google sign-in failed. Try again.')
      }
      if(!email)return fail('This Google account isn’t allowed to use the studio. Try a different account.')
      return go('/',[cookie(SESSION,await seal('user',{email},7200,env),7200),clear(GATE),clear(OAUTH)])
    }
    if(req.method!=='POST')return reply('Not found',404)
    if(path==='/logout')return go('/',[clear(SESSION),clear(GATE),clear(OAUTH)])
    if(path==='/login'){
      if(limited('login'+ip,15))return reply(login('Too many attempts. Wait a minute.'),429,'text/html')
      let password=''
      try{password=new URLSearchParams(await readLimited(req,1200)).get('password')}catch{}
      if(!await passwordOK(password,env))return reply(login('That password didn’t match. Try again.'),401,'text/html')
      if(!key)return reply(login('The host needs to configure the API key before opening the studio.'),503,'text/html')
      return go('/',[cookie(GATE,await seal('gate',{},900,env),900)])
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
