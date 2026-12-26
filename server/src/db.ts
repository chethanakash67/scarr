import 'dotenv/config'
import pg from 'pg'
import { z } from 'zod'
export const db = new pg.Pool({
  connectionString: z.string().min(1).parse(process.env.DATABASE_URL),
  max: 12, connectionTimeoutMillis: 5000, statement_timeout: 12000
})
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
db.on('error', err => console.error('idle database connection lost', err.name))
