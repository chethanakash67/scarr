// What a visit is, without touching the browser, so it can be tested by itself. measure.tsx keeps it.
//
// A visit belongs to one tab. It begins when a page is opened from somewhere else and is over when the
// tab closes, half an hour after a page was last opened or the tab was last left or come back to, or after a day. Refreshing, going back and moving
// around on Scarr continue it. Coming back from another site by a link begins a new one. Which stories
// were opened is only compared in here. It is never sent, and forgotten as soon as it isn't needed.

export type Page='home'|'stories'|'topic'|'story'|'writer'|'guide'
export type Source='search'|'paid'|'link'|'direct'|'unknown'
export type Count={name:string,page:Page,detail?:string,day?:string}
export type Visit={
  began:number,seen:number,
  source:Source,
  /** The path it began on, until it is known what kind of page that is. */
  at?:string,
  landing?:Page,day?:string,
  /** False when it can't be told where this visit began. It is then left out of both numbers. */
  counts:boolean,
  first?:string,wentOn?:boolean,
  read:string[],
  /** True while a page has it. A tab that finds it like this is a copy of another tab. */
  open:boolean
}
const pause=30*60000,longest=24*3600000
export const over=(v:Visit,now:number)=>now-v.seen>pause || now-v.began>longest || now<v.began

/** The visitor is still here, or has just left. Once a visit is over it stays over, and what it kept is forgotten. */
export function touch(v:Visit,now:number){
  if(!over(v,now)){v.seen=now;return}
  v.began=0;v.read=[];delete v.first
}

const searchHosts=/^((www|m)\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$|^((www|cn)\.)?bing\.com$|^((www|html|lite|start|noai)\.)?duckduckgo\.com$|^([a-z]{2}\.)?search\.yahoo\.(com|co\.jp)$|^(www\.)?(ecosia\.org|startpage\.com|qwant\.com|mojeek\.com)$|^search\.(brave\.com|naver\.com)$|^((www|m)\.)?(yandex\.(com|ru|kz|by|uz|com\.tr)|ya\.ru|baidu\.com|sogou\.com)$/
/** Paid clicks look like search clicks. These are the marks that advertisers' systems add to a link. */
export const isPaid=(search:string)=>{
  const q=new URLSearchParams(search)
  return ['gclid','gbraid','wbraid','msclkid','dclid'].some(k=>q.has(k)) || /^(cpc|ppc|cpm|cpv|paid([-_ ]?\w+)?|display|banner|retargeting)$/i.test(q.get('utm_medium')??'')
}
/** Only the kind of place a visit came from. The address itself goes nowhere. */
export function sourceOf(referrer:string,search=''):Source{
  if(isPaid(search))return 'paid'
  // Typed, a bookmark, or an app that doesn't say. Nobody can tell these apart.
  if(!referrer)return 'direct'
  let from:URL
  try{from=new URL(referrer)}catch{return 'unknown'}
  // Google's own app can be a search, or a page it suggested by itself.
  if(/^(android|ios)-app:$/.test(from.protocol))return /googlequicksearchbox/.test(referrer)?'unknown':'link'
  if(!/^https?:$/.test(from.protocol))return 'unknown'
  return searchHosts.test(from.hostname)?'search':'link'
}
const fresh=(now:number,source:Source,at:string,counts=true):Visit=>({began:now,seen:now,source,at,counts,read:[],open:true})
export type Load={now:number,
  /** How the browser opened this page: navigate, reload, back_forward or prerender. */
  how:string,referrer:string,host:string,path:string,search:string}
/** The visit that a newly loaded page belongs to. */
export function resume(saved:Visit|null,{now,how,referrer,host,path,search}:Load):Visit{
  let inside=false
  try{inside=new URL(referrer).host===host}catch{}
  const moved=how==='reload' || how==='back_forward'
  if(saved && !over(saved,now)){
    // The other tab still has this visit and goes on counting it.
    if(saved.open)return fresh(now,'unknown',path,false)
    if(moved || inside)return {...saved,seen:now,open:true}
  }else if(saved && (moved || inside))return fresh(now,'unknown',path)
  // Opened from Scarr in another tab, or this browser keeps nothing. Not a new visit, as far as we know.
  else if(moved || inside)return fresh(now,'unknown',path,false)
  return fresh(now,sourceOf(referrer,search),path)
}
/** A page has appeared with what it is supposed to show. Changes the visit and says what to count. */
export function opened(v:Visit,{page,id,path,now}:{page:Page,id:string,path:string,now:number}):Count[]{
  const counts:Count[]=[{name:'view',page}]
  if(over(v,now)){
    // The tab was left alone for so long that this is somebody coming back.
    for(const key of ['landing','day','first','wentOn'] as const)delete v[key]
    Object.assign(v,fresh(now,'unknown',path))
  }
  v.seen=now
  if(!v.counts)return counts
  if(!v.landing){
    // It began on something that isn't counted: a page that failed or doesn't exist, a search, the editor.
    v.counts=v.at===path;delete v.at
    if(!v.counts)return counts
    v.landing=page;v.day=new Date(now).toISOString().slice(0,10)
    counts.push({name:'visit',page,detail:v.source,day:v.day})
  }
  if(page!=='story' || v.wentOn)return counts
  if(!v.first)v.first=id
  else if(v.first!==id){
    v.wentOn=true;delete v.first
    counts.push({name:'went_on',page:v.landing,detail:v.source,day:v.day})
  }
  return counts
}
