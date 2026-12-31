export type User={id:string,username:string,display_name?:string|null,avatar_version?:string|null}
export const feedLabels={'for-you':'For you',following:'Following',latest:'Latest',top:'Most liked'}
export type Sort=keyof typeof feedLabels
export type Writer={pronouns?:string,work?:string,education?:string,topics?:string[],languages?:string[],links?:{label:string,url:string}[]}
export type Settings={show_replies:boolean,email:string,dob:string|null,show_birthday:boolean,home_feed:Sort,notify_likes:boolean,notify_comments:boolean,notify_follows:boolean,notify_been:boolean,password_set:boolean,google_connected:boolean}
export type Profile=User & {writer:Writer,cover_version:string|null,show_replies:boolean,is_admin?:boolean,needs_username?:boolean,appreciated_by_me:boolean,appreciation_count:number,
  about:string,headline:string,location:string,website:string,theme:string,birthday:string|null,blocked_by_me?:boolean,findable:boolean,follower_count:number,following_count:number,followed_by_me:boolean,post_count:number,average_score:number|null,created_at:string}
export type Post=Pick<User,'avatar_version'|'display_name'> & {
  bookmarked:boolean,tags?:string[],pinned_at:string|null,id:string,body:string,created_at:string,
  // Nobody gets these for an anonymous story, not even its writer. is_mine tells the writer it is theirs.
  username:string|null,user_id:string|null,is_anonymous?:boolean,is_mine?:boolean,
  // Whether Scarr may share it elsewhere. Private to the writer. Null for everyone else.
  allows_sharing?:boolean|null,
  // Private to the writer. Null for everyone else.
  score:number|null,
  // Whether search engines may list it, decided by the server the same way for everyone.
  findable:boolean,experience_type?:string|null,been_count:number,been_by_me:boolean,
  related?:{id?:string,is_anonymous?:boolean,username?:string,display_name?:string|null,excerpt?:string,unavailable?:boolean}|null,
  made:'typed'|'spoken'|'both',editable_until?:string|null,revision?:number|null,
  liked_by_me:boolean,like_count:number,comment_count:number,followed_by_me:boolean
}
export type Related={total:number,next_cursor:string|null,stories:({id:string,username:string|null,display_name:string|null,avatar_version:string|null,user_id:string|null,is_anonymous:boolean,is_mine:boolean,excerpt:string,experience_type:string|null})[]}
export type Notice={
  // Nobody is named when someone has been there, or by an anonymous writer.
  username:string|null,display_name:string|null,avatar_version:string|null,user_id:string|null,
  key:string,kind:'like'|'comment'|'reply'|'follow'|'been'|'related',comment_id:string|null,at:string,total:number,unread:boolean,post_id:string|null,excerpt:string|null,comment:string|null
}
export type Notices={items:Notice[],as_of:string,next_cursor:string|null}
export type Feed={sort:Sort,posts:Post[],next_cursor:string|null,user?:Profile}
// The member this tab was opened for. The API refuses changes once another account is signed in.
let member=''
export function actAs(id?:string){member=id??''}
export async function api<T>(path:string,method='GET',data?:unknown):Promise<T>{
  // A free server may need a minute to wake up. Longer than this, no answer is coming.
  const signal=typeof AbortSignal.timeout==='function'?AbortSignal.timeout(90000):undefined
  // A failed connection otherwise shows the browser's own wording, such as "Failed to fetch".
  const response=await fetch('/api'+path,{
    method,cache:'no-store',credentials:'same-origin',signal,
    headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(member?{'x-scarr-member':member}:{})},
    ...(data===undefined?{}:{body:JSON.stringify(data)})
  }).catch(()=>{throw Error('couldn’t reach the server. check your connection and try again.')})
  if(response.status===204)return undefined as T
  const result=await response.json().catch(()=>null)
  if(!response.ok || !result)throw Object.assign(new Error(result?.error || 'couldn’t reach the server. try again.'),{status:response.status,code:result?.code as string|undefined,latest:result?.latest as unknown})
  return result
}
