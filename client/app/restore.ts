import type {Post} from './model'

// Next remounts a list when the reader comes back to it, which would drop the
// pages they had loaded. Keep each list in memory and hand it back on Back or
// Forward only. Links and reloads always start from fresh data.
const kept=new Map<string,unknown>()
const places=new Map<string,number>()
const recent=new Map<string,Partial<Post>>()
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
  kept.set(key,value)
}
export function keepScroll(key:string,y=0){
  places.set(key,y)
  const save=()=>{places.set(key,window.scrollY)}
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
export function note(id:string,change:Partial<Post>){recent.set(id,{...recent.get(id),...change})}
export function latest(posts:Post[]){return posts.map(p=>({...p,...recent.get(p.id)}))}
export function arrived(posts:Post[]){for(const p of posts)recent.delete(p.id)}
