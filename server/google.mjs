import {fromB64url} from './auth.mjs'

// Google OpenID Connect, authorization code flow. The ID token comes straight from Google's
// token endpoint over TLS in exchange for our client secret, so its claims are trusted without
// a JWKS signature check (Google's documented server-side flow). We still check iss, aud, exp and nonce.
export const googleReady=env=>!!(env.GOOGLE_CLIENT_ID?.trim()&&env.GOOGLE_CLIENT_SECRET?.trim())
export function googleAuthorizeUrl(env,redirect,state,nonce){
  const q=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID.trim(),redirect_uri:redirect,response_type:'code',
    scope:'openid email',state,nonce,prompt:'select_account'})
  return 'https://accounts.google.com/o/oauth2/v2/auth?'+q
}
export async function googleExchange(env,code,redirect,request=(url,init)=>fetch(url,init)){
  const r=await request('https://oauth2.googleapis.com/token',{method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID.trim(),client_secret:env.GOOGLE_CLIENT_SECRET.trim(),
      redirect_uri:redirect,grant_type:'authorization_code'})})
  if(!r.ok)throw Error('Google token exchange failed with HTTP '+r.status)
  const token=(await r.json())?.id_token
  if(typeof token!=='string')throw Error('Google returned no ID token')
  return JSON.parse(fromB64url(token.split('.')[1]||''))
}
const list=v=>(v||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean)
// Returns the verified email when the claims are valid and the account is allowed, else ''.
export function googleEmail(claims,env,nonce){
  const email=typeof claims?.email==='string'?claims.email.toLowerCase():''
  const valid=['https://accounts.google.com','accounts.google.com'].includes(claims?.iss)&&
    claims.aud===env.GOOGLE_CLIENT_ID.trim()&&claims.exp*1000>Date.now()&&
    !!nonce&&claims.nonce===nonce&&claims.email_verified===true&&/^[^@\s]+@[^@\s]+$/.test(email)
  if(!valid)return ''
  const emails=list(env.ALLOWED_EMAILS),domains=list(env.ALLOWED_EMAIL_DOMAINS)
  if(!emails.length&&!domains.length)return email
  return emails.includes(email)||domains.some(d=>email.endsWith('@'+d))?email:''
}
