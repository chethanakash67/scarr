import express,{type Express,type RequestHandler,type Response} from 'express'
import jwt from 'jsonwebtoken'
import {z} from 'zod'
import {db} from './db.js'
import {removeAccount} from './safety.js'

type Account={id:string,username:string,session_version:number}
export const waitDays=30
export const over={code:'account_deleted',error:'the 30 days are over, so this account has been deleted.'}

/** Hides the account and what it wrote, signs it out everywhere and sets the day it is deleted. */
export async function leaveLater(id:string):Promise<string|undefined>{
  const c=await db.connect()
  try{
    await c.query('BEGIN')
    const {rows:[u]}=await c.query(`UPDATE users SET delete_after=now()+make_interval(days=>${waitDays}),session_version=session_version+1
      WHERE id=$1 AND delete_after IS NULL RETURNING delete_after`,[id])
    for(const table of u?['posts','comments']:[])
      await c.query(`UPDATE ${table} SET deleted_at=now(),closed_at=now() WHERE user_id=$1 AND deleted_at IS NULL`,[id])
    await c.query('COMMIT')
    return u?.delete_after
  }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
/** Deletes accounts whose wait is over. Each is checked again as it goes, so running twice is safe. */
export async function removeLeavers(){
  const {rows}=await db.query('SELECT id FROM users WHERE delete_after<=now()')
  for(const {id} of rows)await removeAccount(id,db,true)
  return rows.length
}

export async function leaving(app:Express,{secret,limit,session}:{secret:string,limit:RequestHandler,
  session:(res:Response,u:Account,adminOtp?:boolean)=>Promise<void>}){
  // Signing in proved who they are. This says that they want to stay.
  app.post('/auth/keep',limit,express.json({limit:'4kb'}),async(req,res)=>{
    const {keep}=z.object({keep:z.string().max(2000)}).parse(req.body)
    let claims:{sub:string,version:number,adminOtp:boolean}
    try{
      claims=z.object({sub:z.uuid(),version:z.number().int(),adminOtp:z.boolean()}).parse(jwt.verify(keep,secret,{algorithms:['HS256'],issuer:'longhand-keep'}))
    }catch{res.status(401).json({error:'please sign in again to keep your account.'});return}
    const c=await db.connect()
    let user:Account|undefined,late=false
    try{
      await c.query('BEGIN')
      user=(await c.query(`UPDATE users SET delete_after=NULL WHERE id=$1 AND session_version=$2 AND delete_after>clock_timestamp()
        RETURNING id,username,session_version`,[claims.sub,claims.version])).rows[0]
      late=!user && !!(await c.query('SELECT 1 FROM users WHERE id=$1 AND session_version=$2 AND delete_after<=clock_timestamp()',[claims.sub,claims.version])).rowCount
      // Only what was hidden by leaving comes back, never what they or an administrator had deleted.
      for(const table of user?['posts','comments']:[])
        await c.query(`UPDATE ${table} SET deleted_at=NULL,closed_at=NULL WHERE user_id=$1 AND closed_at IS NOT NULL`,[claims.sub])
      await c.query('COMMIT')
    }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
    // The day has passed while they were deciding. What was promised happens now, not at the next check.
    if(late || (!user && !(await db.query('SELECT 1 FROM users WHERE id=$1',[claims.sub])).rowCount)){
      await removeAccount(claims.sub,db,true)
      res.status(410).json(over);return
    }
    if(!user){res.status(409).json({error:'please sign in again to keep your account.'});return}
    await session(res,user,claims.adminOtp)
  })

  // The site may sleep between visits, so this also runs whenever it starts.
  const sweep=()=>removeLeavers().catch(e=>console.warn('accounts waiting to be deleted were not checked:',e.code??e.message))
  await sweep()
  setInterval(sweep,3600000).unref()
}
