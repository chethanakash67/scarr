'use client'
import {usePathname} from 'next/navigation'
import {useReportWebVitals} from 'next/web-vitals'
import {useEffect} from 'react'
import {opened,resume,touch,type Count,type Page,type Visit} from './visit'

const declined=()=>{const n=navigator as Navigator & {globalPrivacyControl?:boolean};return !!n.globalPrivacyControl || n.doNotTrack==='1'}

// The visit is kept in this tab's own storage, so that a refresh doesn't begin a new one. The browser
// clears it when the tab closes. If it can't be kept, only this page knows it.
const key='longhand:visit'
let visit:Visit|undefined
function save(){try{if(visit)sessionStorage.setItem(key,JSON.stringify(visit))}catch{}}
function forget(){visit=undefined;try{sessionStorage.removeItem(key)}catch{}}
function saved():Visit|null{
  try{
    const v=JSON.parse(sessionStorage.getItem(key)??'null') as Visit|null
    return v && typeof v.began==='number' && typeof v.seen==='number' && Array.isArray(v.read)?v:null
  }catch{return null}
}
const current=()=>visit??=resume(saved(),{now:Date.now(),how:(performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type??'navigate',
  referrer:document.referrer,host:location.host,path:arrivedAt,search:location.search})

let waiting:Count[]=[],timer=0
function flush(){
  clearTimeout(timer);timer=0
  const events=waiting.splice(0,20)
  // Without cookies, so the server can't tell who sent it. Never sent twice: it may have arrived.
  if(events.length)fetch('/api/measure',{method:'POST',keepalive:true,credentials:'omit',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({events})})
    .then(r=>{if(!r.ok)throw Error()})
    // A visit that wasn't counted can't go on to a second story either.
    .catch(()=>{if(visit && events.some(e=>e.name==='visit')){visit.counts=false;save()}})
  if(waiting.length)timer=window.setTimeout(flush,1000)
}
function count(...events:Count[]){
  waiting.push(...events)
  if(waiting.length)timer||=window.setTimeout(flush,4000)
}

// A search is a page of its own. What was searched for stays out of it.
const here=()=>location.pathname+(new URLSearchParams(location.search).get('q')?'?':'')
const arrivedAt=typeof location==='undefined'?'':here()
let shown=''
/** Something real is on the page. Returns how to stop watching it. */
function appeared(page:Page,id:string):()=>void{
  if(declined()){forget();return ()=>{}}
  // Browsers can prepare a page that nobody has opened yet.
  if((document as Document & {prerendering?:boolean}).prerendering){
    let stop=()=>{}
    const go=()=>{stop=appeared(page,id)}
    document.addEventListener('prerenderingchange',go,{once:true})
    return ()=>{document.removeEventListener('prerenderingchange',go);stop()}
  }
  current();settle(page)
  // Once each time it is opened, however often React builds it.
  if(shown!==location.pathname){
    shown=location.pathname
    count(...opened(current(),{page,id,path:here(),now:Date.now()}));save()
  }
  if(page!=='story' || current().read.includes(id))return ()=>{}
  let seconds=0,reached=false
  const tick=setInterval(()=>{
    if(document.hidden)return
    seconds++
    const story=document.querySelector('article .body')?.getBoundingClientRect()
    if(story && innerHeight>=story.top+story.height*.75)reached=true
    if(seconds<20 || !reached)return
    clearInterval(tick)
    const v=current()
    if(!v.read.includes(id)){v.read=[...v.read,id].slice(-50);save();count({name:'story_read',page})}
  },1000)
  return ()=>clearInterval(tick)
}
/** Goes on a page together with its content, and nowhere else. A page that is missing, failed, private
 * or still loading doesn't have it, so it can't be counted, whatever its address looks like. */
export function Opened({page,id=''}:{page:Page,id?:string}){
  useEffect(()=>{
    let stop=()=>{}
    // After every other effect, so <Measure> is ready. Leaving at once counts nothing.
    const wait=setTimeout(()=>{stop=appeared(page,id)},0)
    return ()=>{clearTimeout(wait);stop()}
  },[page,id])
  return null
}
/** Counts visits by kind of page. */
export function Measure(){
  const path=usePathname()
  useReportWebVitals(report)
  useEffect(()=>{
    shown=''
    // Whatever it began on, the visitor has left it. If nothing had appeared there, nothing will.
    if(path!==arrivedAt.split('?')[0])settle(null)
  },[path])
  useEffect(()=>{
    if(declined()){forget();return}
    // Known from the start, so that a refresh after a failed page still knows where the visitor came from.
    current();save()
    const look=()=>{
      if(!visit)return
      touch(visit,Date.now());save()
      if(document.hidden)flush()
    }
    const leave=()=>{if(visit){touch(visit,Date.now());visit.open=false;save()}}
    // Going back can bring this page back as it was, after the tab has been elsewhere.
    const back=(e:PageTransitionEvent)=>{if(e.persisted){visit=saved()??visit;if(visit){visit.open=true;save()}}}
    // On the window, so it runs after the browser's last measurements have come in.
    window.addEventListener('visibilitychange',look);window.addEventListener('pagehide',leave);window.addEventListener('pageshow',back)
    return ()=>{window.removeEventListener('visibilitychange',look);window.removeEventListener('pagehide',leave);window.removeEventListener('pageshow',back)}
  },[])
  return null
}
// The browser measures the page a visit began on, often only once another one is open. The numbers wait
// here until that page has appeared, and are dropped if it never does.
let landing:Page|null|undefined,held:Count[]=[]
const rated=new Set<string>()
function settle(page:Page|null){
  if(landing!==undefined)return
  landing=page
  if(page)count(...held.map(e=>({...e,page})))
  held=[]
}
/** A page could not be shown. What the browser measured was the message about it. */
export const failed=()=>settle(null)
// Stays the same function, so each value is reported once.
function report({name,rating}:{name:string,rating?:string}){
  if(landing===null || !rating || rated.has(name) || declined() || !['LCP','INP','CLS'].includes(name))return
  rated.add(name)
  if(landing)count({name,page:landing,detail:rating});else held.push({name,page:'home',detail:rating})
}
