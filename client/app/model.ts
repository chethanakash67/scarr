export type User={id:string,username:string,display_name?:string|null,avatar_version?:string|null}
export const feedLabels={'for-you':'For you',following:'Following',latest:'Latest',top:'Most liked'}
export type Sort=keyof typeof feedLabels
export type Writer={pronouns?:string,work?:string,education?:string,topics?:string[],languages?:string[],links?:{label:string,url:string}[]}
export type Settings={show_replies:boolean,email:string,dob:string|null,show_birthday:boolean,home_feed:Sort,notify_likes:boolean,notify_comments:boolean,notify_follows:boolean,password_set:boolean,google_connected:boolean}
export type Profile=User & {writer:Writer,cover_version:string|null,show_replies:boolean,is_admin?:boolean,needs_username?:boolean,appreciated_by_me:boolean,appreciation_count:number,
  about:string,headline:string,location:string,website:string,theme:string,birthday:string|null,blocked_by_me?:boolean,follower_count:number,following_count:number,followed_by_me:boolean,post_count:number,average_score:number|null,created_at:string}
export type Post=Pick<User,'avatar_version'|'display_name'> & {
  bookmarked:boolean,tags?:string[],pinned_at:string|null,id:string,username:string,body:string,user_id:string,created_at:string,score:number,
  made:'typed'|'spoken'|'both',editable_until?:string|null,revision?:number|null,
  liked_by_me:boolean,like_count:number,comment_count:number,followed_by_me:boolean
}
export type Notice=Pick<User,'username'|'display_name'|'avatar_version'> & {
  key:string,kind:'like'|'comment'|'reply'|'follow',comment_id:string|null,at:string,total:number,unread:boolean,user_id:string,post_id:string|null,excerpt:string|null,comment:string|null
}
export type Notices={items:Notice[],as_of:string,next_cursor:string|null}
export type Feed={sort:Sort,posts:Post[],next_cursor:string|null,user?:Profile}
// The member this tab was opened for. The API refuses changes once another account is signed in.
let member=''
export function actAs(id?:string){member=id??''}
export async function api<T>(path:string,method='GET',data?:unknown):Promise<T>{
  // A failed connection otherwise shows the browser's own wording, such as "Failed to fetch".
  const response=await fetch('/api'+path,{
    method,cache:'no-store',credentials:'same-origin',
    headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(member?{'x-scarr-member':member}:{})},
    ...(data===undefined?{}:{body:JSON.stringify(data)})
  }).catch(()=>{throw Error('couldn’t reach the server. check your connection and try again.')})
  if(response.status===204)return undefined as T
  const result=await response.json().catch(()=>null)
  if(!response.ok || !result)throw Object.assign(new Error(result?.error || 'couldn’t reach the server. try again.'),{status:response.status,code:result?.code as string|undefined,latest:result?.latest as unknown})
  return result
}
