import 'dotenv/config'
import pg from 'pg'
import type {Response} from 'express'
import { z } from 'zod'
export const db = new pg.Pool({
  connectionString: z.string().min(1).parse(process.env.DATABASE_URL),
  max: 12, connectionTimeoutMillis: 5000, statement_timeout: 12000
})
// The pool only listens to connections that nobody is using. One that is lost in the middle of several
// steps would stop the whole API. The step that was waiting fails by itself, so nothing is missed.
db.on('connect',c=>{c.on('error',()=>{})})
/** The first answer can take a while: the computer may be busy or the database still waking up.
 * Anything else, such as a wrong password, is reported at once. */
async function connected(){
  const until=Date.now()+60000
  for(let told=false;;){
    try{await db.query('SELECT 1');return}
    catch(err){
      const {code,message}=err as {code?:string,message?:string}
      const waking=['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EAI_AGAIN','57P03'].includes(code??'') || /connection timeout|terminated unexpectedly|timeout exceeded/i.test(message??'')
      if(!waking || Date.now()>until)throw err
      if(!told)console.log('Waiting for the database…')
      told=true
      await new Promise(r=>setTimeout(r,500))
    }
  }
}
await connected()
// lower() leaves letters such as É unchanged in databases created with the C locale.
// ICU handles every script and ships with the standard PostgreSQL builds.
const icu=(await db.query("SELECT 1 FROM pg_collation WHERE collname='und-x-icu'")).rowCount
export const fold=(text:string)=>`lower((${text})${icu?' COLLATE "und-x-icu"':''})`
/** True unless either member has blocked the other. Guests see everything. */
export const unblocked=(author:string,viewer:string)=>`${author} NOT IN (
  SELECT blocked_id FROM blocks WHERE blocker_id=${viewer}::uuid
  UNION ALL SELECT blocker_id FROM blocks WHERE blocked_id=${viewer}::uuid)`
export const blockedBetween=async(a:string,b:string)=>!!(await db.query(
  'SELECT 1 FROM blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',[a,b])).rowCount
export const hasBlocked=async(owner:string,viewer?:string)=>!!viewer && !!(await db.query(
  'SELECT 1 FROM blocks WHERE blocker_id=$1 AND blocked_id=$2',[owner,viewer])).rowCount
/** Saves something a member wrote. Their account cannot close or be suspended halfway: either this is
 * finished first and closes with the rest, or nothing is written. Lock the member before anything else.
 * Ask for UPDATE when the member's own row changes, so two saves at once wait instead of blocking each other. */
export async function asMember<T>(res:Response,work:(c:pg.PoolClient)=>Promise<T>,lock:'SHARE'|'UPDATE'='SHARE'):Promise<T|undefined>{
  const c=await db.connect()
  try{
    await c.query('BEGIN')
    const here=await c.query('SELECT 1 FROM users WHERE id=$1 AND session_version=$2 AND delete_after IS NULL AND suspended_at IS NULL FOR '+lock,[res.locals.uid,res.locals.sessionVersion])
    if(!here.rowCount){
      await c.query('ROLLBACK')
      res.status(401).json({error:'you were signed out before this was saved. sign in to try again.'});return
    }
    const result=await work(c)
    await c.query('COMMIT')
    return result
  }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e}finally{c.release()}
}
db.on('error', err => console.error('idle database connection lost', err.name))
