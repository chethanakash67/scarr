import type {Clock,Draft,Version} from './typing'

// Every tab of one member shares one draft in localStorage. Storage has no transactions and tells
// other tabs late, so each draft carries a clock: how often each tab changed its text. A draft that
// counts everything another one counts is newer. If neither does, they were changed at the same
// time and both texts are kept. All tabs work out the same result, whatever order they hear in.
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
type Tagged=NonNullable<Draft['tagged']>
type Published={id:string,did:string,clock:Clock,tagged:Tagged,at:number}
export type Sent={id:string,did:string,clock:Clock,tagged:Tagged,body:string,tags:string[]}
/** What happened to this tab's draft, for the writer to see. */
export type News={both?:boolean,cleared?:boolean,kept?:boolean,dropped?:string[]}

const includes=(a:Clock={},b:Clock={})=>Object.entries(b).every(([tab,n])=>(a[tab]??0)>=n)
const tagsInclude=(a:Tagged={},b:Tagged={})=>Object.entries(b).every(([tag,[,at]])=>(a[tag]?.[1]??-1)>=at)
const sameTags=(a:string[]=[],b:string[]=[])=>[...a].sort().join()===[...b].sort().join()

function hex(bytes:Uint8Array){return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('')}
// randomUUID is missing on plain http addresses.
const random=(size:number)=>hex(crypto.getRandomValues(new Uint8Array(size)))
/** 128 bits that depend on every character. It tells texts apart and is not meant to keep secrets. */
function digest(text:string){
  let a=1779033703,b=3144134277,c=1013904242,d=2773480762
  for(let i=0;i<text.length;i++){
    const k=text.charCodeAt(i)
    a=b^Math.imul(a^k,597399067);b=c^Math.imul(b^k,2869860233)
    c=d^Math.imul(c^k,951274213);d=a^Math.imul(d^k,2716044179)
  }
  a=Math.imul(c^(a>>>18),597399067);b=Math.imul(d^(b>>>22),2869860233)
  c=Math.imul(a^(c>>>17),951274213);d=Math.imul(b^(d>>>19),2716044179)
  a^=b^c^d;b^=a;c^=a;d^=a
  return [a,b,c,d].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('')
}

const version=(d:Draft|Version):Version=>({did:d.did,body:d.body,tags:d.tags??[],keystroke_log:d.keystroke_log,used_voice:d.used_voice,voice_log:d.voice_log,at:d.at})
/** Of two versions, the one worked on last. Ties are settled by the text, so every tab agrees. */
function last<T extends Draft|Version>(a:T,b:T){
  const by=(a.at??0)-(b.at??0) || a.body.length-b.body.length || (a.body>b.body?1:a.body<b.body?-1:0) || a.keystroke_log.length-b.keystroke_log.length
  return by>=0?a:b
}
/** Drops versions whose words are all in the text or in another version. */
function distinct(body:string,all:Version[]){
  const kept:Version[]=[]
  for(const v of [...all].sort((a,b)=>b.body.length-a.body.length || (last(a,b)===a?-1:1))){
    const words=v.body.trim()
    if(words && !body.includes(words) && !kept.some(k=>k.body.includes(words)))kept.push(v)
  }
  return kept
}

/** The same draft and text always get the same ID, in every tab and after a reload. */
function submission(d:Draft|Version){
  const h=digest([d.did,[...d.tags??[]].sort().join(),d.body].join('\n'))
  return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20)
}

const texts=(d:Draft)=>JSON.stringify((d.others??[]).map(v=>v.body))

export class SharedDraft{
  draft:Draft
  /** Something here is not in storage yet. */
  dirty=false
  /** Storage refused a save, so this tab holds the only copy. */
  failed=false
  // This tab already counted the change it is making. The count goes out with the next save.
  private counted=false
  // Never starts again, not even for a new draft, so a number always means one change.
  private count=0
  private me=random(5)
  readonly key:string
  /** Where the last published draft is noted. */
  readonly done:string
  private store:()=>Store
  private clean:(tags:unknown)=>string[]
  private now:()=>number
  constructor(member:string,store:()=>Store,clean:(tags:unknown)=>string[],now=Date.now){
    this.key='longhand:v1:'+member;this.done='longhand:published:'+member
    this.store=store;this.clean=clean;this.now=now
    this.draft=this.blank()
  }
  private blank():Draft{return {body:'',used_voice:false,keystroke_log:[],last:0,tags:[]}}

  private parse(raw:string|null):Draft|null{
    let d:Draft & {sent?:unknown}
    try{d=JSON.parse(raw??'null')}catch{return null}
    if(!d || typeof d.body!=='string' || !Array.isArray(d.keystroke_log))return null
    const tags=this.clean(d.tags??d.tag)
    delete d.tag;delete d.sent
    d.tags=tags
    // Drafts from before clocks look the same to every tab that opens them.
    d.clock??={old:1};d.did??=digest(d.body);d.at??=0
    d.others=Array.isArray(d.others)?d.others.filter(v=>v && typeof v.body==='string' && Array.isArray(v.keystroke_log)):[]
    // A page opened before an update changes tags without noting when.
    const tagged:Tagged=d.tagged??={}
    tags.forEach((t,i)=>{if(!tagged[t]?.[0])tagged[t]=[1,(tagged[t]?.[1]??i-1)+1]})
    for(const [t,[on,at]] of Object.entries(tagged))if(on && !tags.includes(t))tagged[t]=[0,at+1]
    return d
  }

  /** Call before changing the text, the typing history or the voice data. */
  touch(){
    const d=this.draft
    if(!this.counted){
      d.clock={...d.clock,[this.me]:++this.count}
      this.counted=true
    }
    d.did??=random(12);d.at=Math.max(this.now(),(d.at??0)+1);this.dirty=true
  }
  /** For events that belong to the typing history but change no text. */
  mark(){this.dirty=true}
  setTags(next:string[]){
    const d=this.draft,old=d.tags??[],tagged:Tagged={...d.tagged}
    const set=(t:string,on:0|1)=>{tagged[t]=[on,Math.max(this.now(),(tagged[t]?.[1]??0)+1)]}
    for(const t of old)if(!next.includes(t))set(t,0)
    for(const t of next)if(!old.includes(t))set(t,1)
    d.did??=random(12);d.tags=next;d.tagged=tagged;this.dirty=true
  }

  private mergeTags(a:Draft,b:Draft){
    const tagged:Tagged={...a.tagged}
    for(const [t,[on,at]] of Object.entries(b.tagged??{})){
      const mine=tagged[t]
      if(!mine || at>mine[1] || (at===mine[1] && !on))tagged[t]=[on,at]
    }
    // Only so many fit. The newest choice stays, in every tab.
    const on=Object.keys(tagged).filter(t=>tagged[t][0]).sort((x,y)=>tagged[y][1]-tagged[x][1] || (x<y?-1:1))
    const tags=this.clean(on),dropped=on.filter(t=>!tags.includes(t))
    for(const t of dropped)tagged[t]=[0,tagged[t][1]+1]
    return {tagged,tags,dropped}
  }
  /** Brings a stored draft and this tab's together. `behind` means storage misses something. */
  private take(s:Draft):News & {behind:boolean}{
    const l=this.draft
    if(!l.did){
      this.draft=s;return {behind:false}
    }
    const ahead=includes(l.clock,s.clock),older=includes(s.clock,l.clock),same=l.body===s.body
    let next:Draft,news:News={},behind=false
    if(ahead && older && same)next={...(s.keystroke_log.length>l.keystroke_log.length?s:l),others:distinct(l.body,[...l.others??[],...s.others??[]])}
    else if(ahead && !older)next=l
    else if(older && !ahead)next=s
    else{
      const words=(d:Draft)=>d.body.trim()?1:0
      const main=words(l)!==words(s)?(words(l)?l:s):last(l,s),other=main===l?s:l
      next={...main,clock:{...l.clock},others:distinct(main.body,[...l.others??[],...s.others??[],version(other)])}
      for(const [tab,n] of Object.entries(s.clock??{}))next.clock![tab]=Math.max(next.clock![tab]??0,n)
      news={both:next.others!.length>(l.others?.length??0)}
      // The next change here must be counted again. Other tabs reach this same clock by themselves.
      this.counted=false;behind=true
    }
    const {dropped,...tags}=this.mergeTags(l,s)
    next={...next,...tags}
    if(dropped.length)news.dropped=dropped
    behind||=!includes(s.clock,next.clock) || !tagsInclude(s.tagged,next.tagged) || texts(next)!==texts(s)
    this.draft=next
    return {...news,behind}
  }

  /** Writes this tab's draft, after taking in anything newer that is stored. */
  save(force=false):News{
    let news:News={}
    try{
      const raw=this.store().getItem(this.key),s=this.parse(raw)
      let write=this.dirty || force
      if(s){
        const {behind,...rest}=this.take(s)
        news=rest;write||=behind
        // Leaving and returning to a tab is part of the typing history.
        write||=JSON.stringify(this.draft)!==raw
      }
      // A late message can bring back what was published meanwhile.
      if(write && !this.unpublished(this.last())){
        if(s)this.store().removeItem(this.key)
        return {cleared:true}
      }
      // Without a stored draft and without changes, there is nothing to bring back.
      if(write && this.draft.did || (this.dirty && this.draft.keystroke_log.length))this.store().setItem(this.key,JSON.stringify(this.draft))
      this.dirty=this.counted=this.failed=false
    }catch{this.failed=true}
    return news
  }
  /** Another tab wrote this. It may already be out of date. */
  receive(raw:string|null):News{
    const s=this.parse(raw)
    if(!s)return this.sync()
    const waiting=this.dirty,{behind,...news}=this.take(s)
    // An older draft leaves the planned save alone. Anything that had to be combined is saved now.
    if(!behind || (waiting && !news.both && !news.dropped && this.dirty && this.counted))return news
    return {...news,...this.save(true),...(news.both?{both:true}:{}),...(news.dropped?{dropped:news.dropped}:{})}
  }
  /** Compares this tab with what is stored now. */
  sync():News{
    try{
      const raw=this.store().getItem(this.key),s=this.parse(raw)
      if(s){
        const news=this.receive(raw),p=this.last()
        return p && [this.draft,...this.draft.others??[]].some(v=>submission(v)===p.id)?{...news,...this.save(true)}:news
      }
      const d=this.draft
      if(!d.did)return {}
      const p=this.last()
      const published=!!p && includes(p.clock,d.clock) && tagsInclude(p.tagged,d.tagged)
      if(!published && this.unpublished(p) && (this.dirty || this.failed || (p && (p.did===d.did || this.now()-p.at<60000)))){
        // Only an older version was published. This one is still a draft.
        return {...this.save(true),kept:true}
      }
      this.clear()
      return {cleared:!!d.body}
    }catch{this.failed=true;return {}}
  }

  private clear(){this.draft=this.blank();this.dirty=this.counted=this.failed=false}
  /** What was published last from this browser. */
  private last():Published|null{
    try{return JSON.parse(this.store().getItem(this.done)??'null')}catch{return null}
  }
  /** Takes a published text out of this tab's draft. A late message can bring it back. False if nothing is left. */
  private unpublished(p:Published|null){
    const d=this.draft
    if(!p || !d.did || !d.body)return true
    const others=(d.others??[]).filter(v=>submission(v)!==p.id)
    if(submission(d)===p.id){
      if(!others.length){this.clear();return false}
      this.promote(others,d)
    }else if(others.length!==(d.others??[]).length){this.draft={...d,others};this.touch();this.draft.at=d.at}
    return true
  }
  sending():Sent{
    const d=this.draft
    return {id:submission(d),did:d.did!,clock:{...d.clock},tagged:{...d.tagged},body:d.body,tags:[...d.tags??[]]}
  }
  /** Removes exactly what was published. Newer words and other versions stay. */
  published(sent:Sent){
    try{
      const store=this.store(),stored=this.parse(store.getItem(this.key)),d=stored??this.draft
      const equal=(v:Version|Draft)=>v.body===sent.body && sameTags(v.tags,sent.tags)
      const gone=equal(d) || (includes(sent.clock,d.clock) && tagsInclude(sent.tagged,d.tagged))
      const others=(d.others??[]).filter(v=>!equal(v))
      const seen:Published={id:sent.id,did:sent.did,clock:{...sent.clock},tagged:sent.tagged,at:this.now()}
      if(gone){
        for(const [tab,n] of Object.entries(d.clock??{}))seen.clock[tab]=Math.max(seen.clock[tab]??0,n)
        seen.tagged=this.mergeTags({...d,tagged:sent.tagged},d).tagged
      }
      // Tabs read this when the draft disappears, to tell what was published from what was not.
      try{store.setItem(this.done,JSON.stringify(seen))}catch{}
      this.counted=false
      if(!gone){
        if(others.length===(d.others??[]).length){this.sync();return}
        this.draft={...d,others};this.touch();this.draft.at=d.at
      }else if(others.length){
        this.promote(others,d)
      }else{store.removeItem(this.key);this.clear();return}
      store.setItem(this.key,JSON.stringify(this.draft))
      this.dirty=this.counted=false
    }catch{}
  }

  /** Makes a set-aside version the draft. It keeps its age, so it never replaces words being typed now. */
  private promote([v,...others]:Version[],d:Draft){
    this.draft=this.become(v,{...d,others})
    this.touch()
    this.draft.at=v.at??0
  }
  private become(old:Version,d:Draft):Draft{
    // It may have been set aside when other mixes of tags were allowed.
    const v={...old,tags:this.clean(old.tags)}
    const now=this.now(),tagged:Tagged={...d.tagged}
    for(const t of new Set([...d.tags??[],...v.tags]))tagged[t]=[v.tags.includes(t)?1:0,Math.max(now,(tagged[t]?.[1]??0)+1)]
    return {...this.blank(),...v,last:now,clock:d.clock,tagged,others:d.others}
  }
  /** Puts another version in the box and keeps the current one in its place. */
  choose(i:number){
    const d=this.draft,v=d.others?.[i]
    if(!v)return
    const rest=d.others!.filter((_,n)=>n!==i)
    this.draft=this.become(v,{...d,others:distinct(v.body,[...rest,version(d)])})
    this.touch()
  }
  discard(i:number){
    this.touch()
    this.draft.others=this.draft.others?.filter((_,n)=>n!==i)
  }
}
