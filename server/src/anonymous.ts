import {unblocked} from './db.js'

// The writer of an anonymous story is left out inside the query itself, for everyone, also for
// themselves and for administrators. Nothing after it can sort by, count or return who they are.

/** True for a comment or a report about the writer of an anonymous story, on that story. */
export const veiled=(x:string)=>`EXISTS(SELECT 1 FROM posts v WHERE v.id=${x}.post_id AND v.is_anonymous AND v.user_id=${x}.user_id)`
/** Public details of the writer in `u`, or nothing. */
export const byline=(hidden:string,columns=['id AS user_id','username','display_name','avatar_version'])=>columns.map(c=>{
  const [from,to=from]=c.split(' AS ')
  return `CASE WHEN NOT ${hidden} THEN u.${from} END AS ${to}`
}).join(',')
/** Leaves out accounts that are waiting to be deleted. */
export const staying=(user:string)=>`${user} NOT IN (SELECT id FROM users WHERE delete_after IS NOT NULL)`
// Blocking somebody must not make an anonymous story disappear. That would tell whose it is.
export const storyShown=(p:string,viewer:string)=>`(${staying(p+'.user_id')} AND (${p}.is_anonymous OR ${unblocked(p+'.user_id',viewer)}))`
export const commentShown=(c:string,viewer:string)=>`(${staying(c+'.user_id')} AND (${veiled(c)} OR ${unblocked(c+'.user_id',viewer)}))`
