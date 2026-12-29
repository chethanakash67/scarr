import type {Post} from './model'

// Next remounts a list when the reader comes back to it, which would drop the
// pages they had loaded. Keep each list in memory and hand it back on Back or
// Forward only. Links and reloads always start from fresh data.
// Only the newest are kept, so a tab that stays open for days does not keep growing.
function put<T>(map:Map<string,T>,key:string,value:T,most:number){
  map.delete(key);map.set(key,value)
  if(map.size>most)map.delete(map.keys().next().value!)
}
const kept=new Map<string,unknown>()
const places=new Map<string,number>()
const recent=new Map<string,Partial<Post>>()
// Writers unfollowed here, and when. Following lists loaded before that still show them.
const left=new Map<string,number>()
let returning=false
if(typeof window!=='undefined'){
  window.addEventListener('popstate',()=>{returning=true})
  document.addEventListener('click',()=>{returning=false},true)
}
/** A search or filter is a new visit even when it follows Back. */
export function startFresh(){returning=false}
export function restored<T>(key:string):{value:T,y:number}|undefined{
  return returning && kept.has(key)?{value:kept.get(key) as T,y:places.get(key)??0}:undefined
}
export function keep(key:string,value:unknown){
  put(kept,key,value,20)
}
export function keepScroll(key:string,y=0){
  put(places,key,y,20)
  const save=()=>{put(places,key,window.scrollY,20)}
  window.addEventListener('scroll',save,{passive:true})
  return ()=>window.removeEventListener('scroll',save)
}
// "back to feed" can only step back when the feed is the page just before this one.
let at:string|undefined,feedBefore=false
export function visit(path:string){
  if(path===at)return
  feedBefore=at==='/' && !returning
  at=path
}
export const cameFromFeed=()=>feedBefore
// A like or save made on another page is newer than the list being handed back.
export function note(id:string,change:Partial<Post>){put(recent,id,{...recent.get(id),...change},500)}
export function latest(posts:Post[]){return posts.map(p=>({...p,...recent.get(p.id)}))}
// Lists kept from before these posts arrived are older still, so remember the new state.
export function arrived(posts:Post[]){for(const p of posts)if(recent.has(p.id))recent.set(p.id,p)}
export function followed(id:string,yes:boolean){if(yes)left.delete(id);else put(left,id,Date.now(),500)}
export const stillFollowed=(posts:Post[])=>posts.filter(p=>!p.user_id || !left.has(p.user_id))
/** A Following list asked for after someone was unfollowed is right about who is in it. */
export function followedAgain(posts:Post[],asked=Date.now()){for(const p of posts)if(p.user_id && (left.get(p.user_id)??Infinity)<asked)left.delete(p.user_id)}
