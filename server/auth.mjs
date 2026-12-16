const encoder=new TextEncoder()
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
function equal(a,b){
  if(a.length!==b.length)return false
  let diff=0
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i)
  return diff===0
}
export async function passwordOK(password,env){
  if(!password||password.length>200)return false
  if(env.SITE_PASSWORD)return equal(password,env.SITE_PASSWORD)
  const raw=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveBits'])
  const hash=await crypto.subtle.deriveBits({name:'PBKDF2',salt:encoder.encode('cadence-10ecc9f32106'),hash:'SHA-256',iterations:100000},raw,256)
  return equal(hex(hash),'643a88fa3bc15883a51a5bbbc94065d6fde86db49dec7f3d03aa4790c3626653')
}
async function sign(value,env){
  const key=await crypto.subtle.importKey('raw',encoder.encode(env.SESSION_SECRET||env.OPENAI_API_KEY),
    {name:'HMAC',hash:'SHA-256'},false,['sign'])
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode('cadence-v2/'+value)))
}
export async function issue(env){
  const value=(Date.now()+7200000)+'.'+crypto.randomUUID()
  return value+'.'+await sign(value,env)
}
export async function authorized(request,env){
  const v=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-cadence=(\d+\.[0-9a-f-]+)\.([a-f0-9]{64})(?:;|$)/)
  return !!v&&Number(v[1].split('.')[0])>Date.now()&&equal(v[2],await sign(v[1],env))
}
const counters=new Map()
export function limited(key,max){
  const now=Date.now()
  if(counters.size>2048)for(const [k,v] of counters)if(v.until<now)counters.delete(k)
  if(!counters.has(key)&&counters.size>4096)return true
  let slot=counters.get(key)
  if(!slot||slot.until<now){slot={count:0,until:now+60000};counters.set(key,slot)}
  return ++slot.count>max
}
