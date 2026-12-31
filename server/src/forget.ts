import {db} from './db.js'

/** Totals are deleted once they are more than this many days old. */
export const keptDays=400
/** Reading totals are kept by the day in UTC, whatever the time zone of the database or the server. */
export const today="(now() AT TIME ZONE 'UTC')::date"
/** Deletes old reading totals and says which day it is for the database. Says nothing if another copy of
 * the API is doing it right now. */
export async function forgetOldCounts():Promise<string|undefined>{
  const c=await db.connect()
  let broken:Error|undefined
  try{
    await c.query('BEGIN')
    const {rows:[mine]}=await c.query(`SELECT pg_try_advisory_xact_lock(451093) AS ok,(${today})::text AS day`)
    if(mine.ok)for(const table of ['reading_counts','reading_visits'])await c.query(`DELETE FROM ${table} WHERE day<${today}-${keptDays}`)
    await c.query('COMMIT')
    return mine.ok?mine.day:undefined
  }catch(e){
    // A connection that can't even be rolled back is not given to anyone else.
    await c.query('ROLLBACK').catch(err=>{broken=err})
    throw e
  }finally{c.release(broken)}
}
/** Runs when the API starts and once for every new day after that, also while counting is off: what was
 * counted before still has to go. Between those it doesn't touch the database. If it fails or another
 * copy is busy, the next check tries again. */
export function keepForgetting(forget=forgetOldCounts,every=600000){
  let done='',busy=false
  const check=async()=>{
    if(busy || done===new Date().toISOString().slice(0,10))return
    busy=true
    try{done=await forget()??''}
    catch(e){console.warn('old reading totals were not deleted, trying again soon:',(e as {code?:string}).code??(e as Error).name)}
    finally{busy=false}
  }
  void check()
  const timer=setInterval(check,every);timer.unref()
  return ()=>clearInterval(timer)
}
