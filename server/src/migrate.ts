import {readFile, readdir} from 'node:fs/promises'
import {db} from './db.js'
import {rescore} from './score.js'
const path = new URL('../migrations/',import.meta.url)
const conn = await db.connect()
try {
  await conn.query('BEGIN')
  await conn.query('SELECT pg_advisory_xact_lock(451092)')
  await conn.query('CREATE TABLE IF NOT EXISTS migrations(name text PRIMARY KEY)')
  for (const name of (await readdir(path)).filter(f=>f.endsWith('.sql')).sort()) {
    if ((await conn.query('SELECT name FROM migrations WHERE name=$1',[name])).rowCount) continue
    await conn.query(await readFile(new URL(name,path),'utf8'))
    await conn.query('INSERT INTO migrations(name) VALUES ($1)',[name])
    console.log('applied',name)
  }
  await conn.query('COMMIT')
  try{
    const count=await rescore(db)
    if(count)console.log('scored '+count+' older posts again')
  }catch(err){console.warn('older posts keep their previous score for now:',(err as Error).message)}
} catch(err) {
  await conn.query('ROLLBACK').catch(()=>{})
  throw err
} finally {
  conn.release()
  await db.end()
}
