import {createPublicKey, type KeyObject} from 'node:crypto'
import jwt from 'jsonwebtoken'
import {z} from 'zod'
import {codeEmail} from './email.js'

export type Purpose='login'|'signup'|'reset'|'google'|'password'|'delete'
export const emailSchema=z.string().trim().toLowerCase().max(254).pipe(z.email())
  .refine(value=>!value.startsWith('+') || !/@(gmail|googlemail)\.com$/.test(value),'check your email address')
export const emailReady=()=>Boolean(process.env.RESEND_API_KEY && process.env.OTP_FROM)

export async function sendCode(email:string,purpose:Purpose,code:string,id:string){
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
    headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':id},
    body:JSON.stringify({
      from:process.env.OTP_FROM,to:[email],...codeEmail(purpose,code)
    })
  })
  if(!response.ok){
    // Status only. Never log addresses, codes or the provider's reply.
    console.error('Scarr email was refused by Resend, status',response.status)
    throw Error('mail delivery failed')
  }
}

export class GoogleKeyError extends Error {}
export class GoogleNonceError extends Error {}
const signatureKey=z.object({
  kty:z.literal('RSA'),kid:z.string().min(1),alg:z.literal('RS256'),use:z.literal('sig'),n:z.string(),e:z.string()
})
let keys=new Map<string,KeyObject>()
let expires=0
let refreshed=0
let pending:Promise<void>|undefined
async function refreshKeys(){
  // Only the configured Google endpoint can supply keys. No URLs from tokens.
  const response=await fetch('https://www.googleapis.com/oauth2/v3/certs',{
    signal:AbortSignal.timeout(6000),redirect:'error'
  })
  if(!response.ok)throw Error('unable to load provider keys')
  const jwks=z.object({keys:z.array(z.unknown())}).parse(await response.json())
  const next=new Map<string,KeyObject>()
  for(const entry of jwks.keys){
    const key=signatureKey.safeParse(entry)
    if(key.success)next.set(key.data.kid,createPublicKey({format:'jwk',key:key.data}))
  }
  if(!next.size)throw Error('no supported Google keys')
  const ttl=Number(response.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1]??300)
  keys=next
  refreshed=Date.now()
  expires=refreshed+Math.min(ttl,86400)*1000
}
export async function verifyGoogle(credential:string,clientId:string,nonce:string){
  // The decoded header selects a key only. Trust claims after signature verification.
  const kid=jwt.decode(credential,{complete:true})?.header.kid
  if(!kid || kid.length>128)throw Error('missing key')
  if(Date.now()>=expires || (!keys.has(kid) && Date.now()-refreshed>60000)){
    pending??=refreshKeys().catch((failure:unknown)=>{
      const code=(failure as {cause?:{code?:unknown}})?.cause?.code
      throw new GoogleKeyError(typeof code==='string' && /^[A-Z0-9_]+$/.test(code)?code:'KEY_FETCH_FAILED')
    }).finally(()=>{pending=undefined})
    await pending
  }
  const key=keys.get(kid)
  if(!key)throw Error('unknown key')
  const claims=jwt.verify(credential,key,{
    algorithms:['RS256'],audience:clientId,issuer:['accounts.google.com','https://accounts.google.com'],
    maxAge:'1h'
  })
  if(typeof claims==='string' || claims.nonce!==nonce)throw new GoogleNonceError()
  const payload=z.object({
    sub:z.string().min(1).max(255),email:emailSchema,email_verified:z.union([z.literal(true),z.literal('true')]),
    exp:z.number().int(),iat:z.number().int(),
    azp:z.literal(clientId).optional(),hd:z.string().min(1).optional()
  }).parse(claims)
  if(payload.iat>Math.floor(Date.now()/1000)+60)throw Error('invalid issue time')
  return {sub:payload.sub,email:payload.email,authoritative:payload.email.endsWith('@gmail.com') || !!payload.hd}
}
