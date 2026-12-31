import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import 'dotenv/config'
import pg from 'pg'
import jwt from 'jsonwebtoken'

export function agent(cookie=''){
  // Every member has an address of their own, so tests do not share rate limits.
  const visitor='10.'+[...crypto.getRandomValues(new Uint8Array(3))].join('.')
  return async(path,method='GET',payload,status=200)=>{
    const r=await fetch('http://127.0.0.1:'+(process.env.PORT||4000)+path,{
      method,headers:{cookie,'x-scarr-visitor':visitor,'content-type':'application/json'},body:JSON.stringify(payload)})
    const data=r.status===204?null:await r.json()
    assert.equal(r.status,status,method+' '+path+' '+(data?.error||r.status))
    if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0]
    return data
  }
}
export function admin(){
  const email=(process.env.ADMIN_EMAILS??'').split(',')[0].trim()
  assert.ok(email,'set ADMIN_EMAILS to a made-up address in server/.env')
  return email
}
/** Everything in the sitemap, from all of its files. */
export async function publicPages(ask){
  const {files}=await ask('/public-pages?kind=files'),out={posts:[],people:[]}
  for(const kind of ['posts','people'])for(const file of files[kind])out[kind].push(...(await ask('/public-pages?file='+file+'&kind='+kind))[kind])
  return out
}
const zero={removed:0,rhythm:0,sentences:0,speed:0,session:0}
export async function setup(run){
  assert.equal(new URL(process.env.DATABASE_URL).pathname,'/longhand_test')
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL})
  const t='s'+randomUUID().slice(0,8),ids=[]
  const add=async(name,email=t+name+'@example.invalid',hash='test',sub=null)=>{
    const {rows:[u]}=await pool.query('INSERT INTO users(username,email,password_hash,google_sub,display_name,email_verified_at) VALUES($1,$2,$3,$4,$1,now()) RETURNING id',[t+name,email,hash,sub])
    ids.push(u.id)
    const token=jwt.sign({version:0,adminOtp:name==='boss'},process.env.JWT_SECRET,{issuer:'longhand',subject:u.id,expiresIn:'1h'})
    return {id:u.id,name:t+name,cookie:'longhand_session='+token,as:agent('longhand_session='+token)}
  }
  const story=async(user,body,...tags)=>(await pool.query(`INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log,tags)
    VALUES($1,$2,char_length($2),0,$3,'[]',$4) RETURNING id`,[user.id,body,zero,tags])).rows[0].id
  try{await run({pool,t,add,story,guest:agent()})}
  finally{await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[ids]);await pool.end()}
}
