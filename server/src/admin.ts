import 'dotenv/config'
import {db} from './db.js'

// The administrators, from the ADMIN_EMAILS setting. Same rules as longhand_email_key in the database.
function emailKey(email:string){
  const [name,domain]=email.trim().toLowerCase().split('@')
  return domain==='gmail.com' || domain==='googlemail.com'?name.split('+')[0].replaceAll('.','')+'@gmail.com':name+'@'+domain
}
export const adminKeys=(process.env.ADMIN_EMAILS??'').split(',').filter(email=>/^[^@\s]+@[^@\s]+$/.test(email.trim())).map(emailKey)
if(!adminKeys.length)console.warn('ADMIN_EMAILS is not set, so nobody has administrator access.')
const admins=new Set(adminKeys)
export function isAdminKey(key:string){return admins.has(key)}

// Reserve Gmail aliases too. Only accept the exact primary address for admin auth.
export async function mailbox(email:string){
  const {rows:[{key}]}=await db.query('SELECT longhand_email_key($1) AS key',[email])
  const admin=isAdminKey(key)
  return {admin,alias:admin && email!==key}
}
