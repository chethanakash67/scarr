import type {Clock,Draft,Picked,Veil,Version} from './typing'

// Every tab of one member shares one draft in localStorage. Storage has no transactions and tells
// other tabs late, so each draft carries a clock: how often each tab changed its text. A draft that
// counts everything another one counts is newer. If neither does, they were changed at the same
// time and both texts are kept. All tabs work out the same result, whatever order they hear in.
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
type Tagged=NonNullable<Draft['tagged']>
/** Which draft was published or discarded. `all` also covers versions that were set aside. Otherwise
 * `aside` tells them apart: one that was left over may be the text on screen in another tab. */
export type Published={id:string,did:string,clock:Clock,tagged:Tagged,picked?:Picked,ticks?:Clock,at:number,all?:boolean,aside?:string[]}
export type Sent={aside:string[],id:string,did:string,clock:Clock,tagged:Tagged,picked:Picked,ticks:Clock,undone:Clock,body:string,tags:string[]}
/** What happened to this tab's draft, for the writer to see. */
export type News={both?:boolean,cleared?:boolean,kept?:boolean,dropped?:string[],unshared?:boolean}

const includes=(a:Clock={},b:Clock={})=>Object.entries(b).every(([tab,n])=>(a[tab]??0)>=n)
const tagsInclude=(a:Tagged={},b:Tagged={})=>Object.entries(b).every(([tag,[,at]])=>(a[tag]?.[1]??-1)>=at)
const picks=['type','related','anonymous','sharing'] as const
// Part of what makes a post the same post. Changing the other two and trying again must find the
// first attempt, so nobody publishes a story both with and without their name.
const identifying=['type','related'] as const
type Key=typeof picks[number]
const picksInclude=(a:Picked={},b:Picked={})=>picks.every(k=>(a[k]?.[1]??-1)>=(b[k]?.[1]??-1))
export const chosen=(d:Draft|Version,key:Key):string|null=>'picked' in d?(d as Draft).picked?.[key]?.[0]??null:(d as Version)[key]??null
// The other two choices do not bring back a text that has ended. Ticks are remembered by themselves.
// Before anything is typed, the choices are all there is, and only the end of that very draft ends them.
const typed=(d:Pick<Draft,'clock'>)=>Object.keys(d.clock??{}).length>0
type Ended=Pick<Draft,'did'|'clock'|'tagged'|'picked'>
const covers=(a:Ended,b:Ended)=>includes(a.clock,b.clock) && tagsInclude(a.tagged,b.tagged)
  && (typed(b)?identifying.every(k=>(a.picked?.[k]?.[1]??-1)>=(b.picked?.[k]?.[1]??-1)):a.did===b.did && picksInclude(a.picked,b.picked))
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

/** Whether this text ended with that draft. */
const over=(p:Ended & Pick<Published,'all'|'aside'>,d:Draft)=>covers(p,d) && (!!p.all || !p.aside?.includes(digest(d.body)))
const version=(d:Draft|Version):Version=>({ticks:d.ticks,undone:d.undone,did:d.did,body:d.body,tags:d.tags??[],type:chosen(d,'type'),related:chosen(d,'related'),anonymous:chosen(d,'anonymous'),sharing:chosen(d,'sharing'),keystroke_log:d.keystroke_log,used_voice:d.used_voice,voice_log:d.voice_log,at:d.at})
/** Of two versions, the one worked on last. Ties are settled by the text, so every tab agrees. */
function last<T extends Draft|Version>(a:T,b:T){
  const by=(a.at??0)-(b.at??0) || a.body.length-b.body.length || (a.body>b.body?1:a.body<b.body?-1:0) || a.keystroke_log.length-b.keystroke_log.length
  return by>=0?a:b
}
// Whether a story will be anonymous is never decided by comparing times. Every tick of the box is counted,
// and so is what each text had undone. Taking a tick back undoes only the ticks its writer could see, and
// only for the text on screen. Both only ever grow, so all tabs and devices agree, whatever they hear first.
const most=(a:Clock={},b:Clock={})=>{
  const all={...a}
  for(const [who,n] of Object.entries(b))all[who]=Math.max(all[who]??0,n)
  return all
}
/** The ticks that still count for this text. */
const active=(v:Veil):Clock=>Object.fromEntries(Object.entries(v.ticks??{}).filter(([who,n])=>n>(v.undone?.[who]??0)))
const veiled=(v:Veil)=>Object.keys(active(v)).length>0
/** Every tick made on any version of a story, by the ID of its draft. */
type Stories=Record<string,Clock>
/** Brings the ticks of a draft together with those of other copies. The same words share everything that
 * was decided about them. All versions of one story share every tick, because taking it back on one of
 * them says nothing about the others. A tick that still counts for one text reaches the whole draft. */
function veil(d:Draft,copies:(Draft|Version)[],stories:Stories):Draft{
  const all=[d,...d.others??[],...copies],byText=new Map<string,Veil>()
  for(const t of all)if(t.did)stories[t.did]=most(stories[t.did],t.ticks)
  // Nobody ever ticked the box, as for most drafts.
  if(!all.some(t=>Object.keys(t.ticks??{}).length || (t.did && Object.keys(stories[t.did]).length)))return {...d,ticks:{},undone:{}}
  for(const t of all){
    const v=byText.get(t.body)
    byText.set(t.body,{ticks:most(most(v?.ticks,t.ticks),t.did?stories[t.did]:{}),undone:most(v?.undone,t.undone)})
  }
  let still:Clock={}
  for(const v of byText.values())still=most(still,active(v))
  const own=(t:Draft|Version)=>{const v=byText.get(t.body)!;return {ticks:most(v.ticks,still),undone:v.undone}}
  const mine=own(d),name=veiled(mine)?'yes':null,was=d.picked?.anonymous
  // Everything else reads the plain choice.
  return {...d,...mine,picked:(was?.[0]??null)===name?d.picked:{...d.picked,anonymous:[name,was?.[1]??1]},
    others:d.others?.map(v=>{const o=own(v);return {...v,...o,anonymous:veiled(o)?'yes':null}})}
}
const counts=(c:unknown):Clock=>Object.fromEntries(Object.entries(c && typeof c==='object'?c:{}).filter(([,n])=>typeof n==='number' && n>0))
/** A draft stored before ticks were counted, or changed since by a page that does not count them. */
function counted(v:Veil,choice:string|null,at:number,before=0):Veil{
  const ticks=counts(v.ticks),undone=counts(v.undone)
  if(choice==='yes' && !veiled({ticks,undone}))ticks.old=Math.max(1,Math.ceil(at),(undone.old??0)+1)
  else if(!v.ticks && !choice && before>0)ticks.old=undone.old=Math.ceil(before)
  return {ticks,undone}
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
  // Added only when chosen, so drafts from before these existed keep their ID.
  const extra=identifying.flatMap(k=>chosen(d,k)?['\n'+k+':'+chosen(d,k)]:[])
  const h=digest([d.did,[...d.tags??[]].sort().join(),d.body].join('\n')+extra.join(''))
  return h.slice(0,8)+'-'+h.slice(8,12)+'-4'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20)
}

const sorted=(c:Clock={})=>Object.entries(c).sort(([a],[b])=>a<b?-1:1)
const texts=(d:Draft)=>[[sorted(d.ticks),sorted(d.undone)],...(d.others??[]).map(v=>[v.body,sorted(v.ticks),sorted(v.undone)])]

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
  private ticked=0
  /** Ticks made while nothing was typed yet, in any tab, until something is typed here. */
  private early:Clock={}
  private me=random(5)
  readonly key:string
  /** Where the last published draft is noted. */
  readonly done:string
  /** Drafts discarded here that the server has not heard about yet. */
  readonly waiting:string
  /** The ticks of each story. They outlive its texts: one version may be published or thrown away while
   * another, not heard of yet, goes on. */
  readonly ticks:string
  /** What the server was last told of them. */
  readonly told:string
  private stories:Stories={}
  private stored:Stories={}
  private read:string|null=null
  private unsent:Published[]=[]
  private store:()=>Store
  private clean:(tags:unknown)=>string[]
  private now:()=>number
  constructor(member:string,store:()=>Store,clean:(tags:unknown)=>string[],now=Date.now){
    this.key='longhand:v1:'+member;this.done='longhand:published:'+member;this.waiting='longhand:ended:'+member;this.ticks='longhand:ticks:'+member;this.told='longhand:told:'+member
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
    const picked:Picked={}
    for(const k of picks){
      const p=d.picked?.[k]
      if(Array.isArray(p) && typeof p[1]==='number' && (p[0]===null || /^[a-z0-9-]{3,36}$/.test(p[0])))picked[k]=p
    }
    d.picked=picked
    const name=picked.anonymous
    Object.assign(d,counted(d,name?.[0]??null,name?.[1]??0,name?.[2]??name?.[1]))
    d.others=(Array.isArray(d.others)?d.others.filter(v=>v && typeof v.body==='string' && Array.isArray(v.keystroke_log)):[])
      .map(v=>({...v,...counted(v,v.anonymous??null,1)}))
    // A page opened before an update changes tags without noting when.
    const tagged:Tagged=d.tagged??={}
    tags.forEach((t,i)=>{if(!tagged[t]?.[0])tagged[t]=[1,(tagged[t]?.[1]??i-1)+1]})
    for(const [t,[on,at]] of Object.entries(tagged))if(on && !tags.includes(t))tagged[t]=[0,at+1]
    return d
  }

  /** Always becomes this tab's draft, or ticks learned on the way would be missed. */
  private veil(d:Draft,copies:(Draft|Version)[]=[],heard:Stories={}):Draft{
    try{
      const raw=this.store().getItem(this.ticks)
      if(raw!==this.read){
        this.stored={};this.read=raw
        for(const [did,ticks] of Object.entries(JSON.parse(raw??'{}') as object))this.stories[did]=most(this.stories[did],this.stored[did]=counts(ticks))
      }
    }catch{}
    for(const [did,ticks] of Object.entries(heard))this.stories[did]=most(this.stories[did],ticks)
    const next=veil(d,copies,this.stories)
    // Written only if storage misses something, or two tabs would go on correcting each other.
    const news=[...new Set([...Object.keys(heard),d.did,...[...d.others??[],...copies].map(v=>v.did)])].filter(did=>did && !includes(this.stored[did],this.stories[did]))
    if(news.length)try{
      for(const did of news as string[]){const ticks=this.stories[did];delete this.stories[did];this.stories[did]=ticks}
      // Only the latest stories. Older ones have ended everywhere long ago.
      this.stories=Object.fromEntries(Object.entries(this.stories).filter(([,t])=>Object.keys(t).length).slice(-60))
      const now=JSON.stringify(this.stories)
      this.store().setItem(this.ticks,now);this.read=now;this.stored={...this.stories}
    }catch{}
    return next
  }
  /** The versions set aside and the ticks of every text, the same for equal drafts. */
  texts=texts
  /** Call before changing the text, the typing history or the voice data. */
  touch(){this.early={};this.bump()}
  private bump(){
    const d=this.draft
    if(!this.counted){
      d.clock={...d.clock,[this.me]:++this.count}
      this.counted=true
    }
    d.did??=random(12);d.at=Math.max(this.now(),(d.at??0)+1);this.dirty=true
  }
  /** The draft as it is sent elsewhere. What is typed after this counts as a new change, even before
   * this browser stores it. Otherwise publishing this copy would also cover words it never had. */
  copy():Draft{this.counted=false;return this.draft}
  /** For events that belong to the typing history but change no text. */
  mark(){this.dirty=true}
  setTags(next:string[]){
    const d=this.draft,old=d.tags??[],tagged:Tagged={...d.tagged}
    const set=(t:string,on:0|1)=>{tagged[t]=[on,Math.max(this.now(),(tagged[t]?.[1]??0)+1)]}
    for(const t of old)if(!next.includes(t))set(t,0)
    for(const t of next)if(!old.includes(t))set(t,1)
    d.did??=random(12);d.clock??={};d.tags=next;d.tagged=tagged;this.dirty=true
  }

  /** Chooses or clears the kind of experience, or the story this one answers. */
  pick(key:Key,value:string|null){
    const d=this.draft
    if(chosen(d,key)===value)return
    d.did??=random(12);d.clock??={};d.picked={...d.picked,[key]:[value,Math.max(this.now(),(d.picked?.[key]?.[1]??0)+1)]};this.dirty=true
    if(key!=='anonymous')return
    if(value)d.ticks={...d.ticks,[this.me]:++this.ticked}
    // Every tick seen here, but only for the text shown now. The versions set aside stay anonymous.
    else for(const t of [d,...d.others??[]])d.undone=most(d.undone,t.ticks)
    this.draft=this.veil(d)
  }
  private mergePicks(a:Picked={},b:Picked={}):Picked{
    const picked:Picked={...a}
    for(const k of picks){
      const mine=a[k],other=b[k]
      // At the same moment, the careful choice wins: no name, and no sharing.
      const wins=(a:string|null,b:string|null)=>k==='sharing'?(a??'')<(b??''):(a??'')>(b??'')
      if(other && (!mine || other[1]>mine[1] || (other[1]===mine[1] && wins(other[0],mine[0]))))picked[k]=other
    }
    return picked
  }
  /** Allowing Scarr to share a story counts only for the text it was allowed for. If that was chosen
   * while looking at another text, it stays off. */
  private combine(main:Draft,other:Draft){
    const picked=this.mergePicks(main.picked,other.picked),mine=main.picked?.sharing,theirs=other.picked?.sharing
    const unshared=main.body!==other.body && theirs?.[0]==='yes' && mine?.[0]!=='yes' && !(mine && mine[1]>=theirs[1])
    if(unshared)picked.sharing=[null,theirs![1]+1]
    return {picked,unshared}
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
      this.draft=this.veil(s);return {behind:JSON.stringify(texts(this.draft))!==JSON.stringify(texts(s))}
    }
    for(const d of [l,s])if(!typed(d))this.early=most(this.early,active(d))
    // A late message can bring back a draft that has ended. It must not end a new one with it, in which
    // only the choices were made so far.
    const p=this.last()
    if(p && !typed(l) && typed(s) && (s.others?.length?p.all && covers(p,s):over(p,s) || submission(s)===p.id)){
      this.hear(s.did!,s.ticks);return {behind:true}
    }
    const ahead=includes(l.clock,s.clock),older=includes(s.clock,l.clock),same=l.body===s.body
    let next:Draft,news:News={},behind=false,main=l
    // Drafts with nothing typed yet may have been started in two places. Everyone keeps the same one.
    if(ahead && older && same)next={...(s.keystroke_log.length>l.keystroke_log.length?s:l),did:l.did<s.did!?l.did:s.did,others:distinct(l.body,[...l.others??[],...s.others??[]])}
    else if(ahead && !older)next=l
    else if(older && !ahead)next=main=s
    else{
      const words=(d:Draft)=>d.body.trim()?1:0
      main=words(l)!==words(s)?(words(l)?l:s):last(l,s)
      next={...main,clock:{...l.clock},others:distinct(main.body,[...l.others??[],...s.others??[],version(main===l?s:l)])}
      for(const [tab,n] of Object.entries(s.clock??{}))next.clock![tab]=Math.max(next.clock![tab]??0,n)
      news={both:next.others!.length>(l.others?.length??0)}
      // The next change here must be counted again. Other tabs reach this same clock by themselves.
      this.counted=false;behind=true
    }
    const {dropped,...tags}=this.mergeTags(l,s)
    const {picked,unshared}=this.combine(main,main===l?s:l)
    // Also counts the ticks of texts that disappear because all their words are in another one.
    next=this.veil({...next,...tags,picked},[l,s,...l.others??[],...s.others??[]])
    if(unshared)news.unshared=true
    if(dropped.length)news.dropped=dropped
    behind||=next.did!==s.did || !includes(s.clock,next.clock) || !tagsInclude(s.tagged,next.tagged) || !picksInclude(s.picked,next.picked) || JSON.stringify(texts(next))!==JSON.stringify(texts(s))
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
        news={cleared:true}
        if(!this.draft.did)return news
      }
      // Without a stored draft and without changes, there is nothing to bring back.
      if(write && this.draft.did || (this.dirty && this.draft.keystroke_log.length)){
        const next=JSON.stringify(this.draft)
        // Storing the same again would only make the other tabs answer.
        if(next!==raw || news.cleared)this.store().setItem(this.key,next)
      }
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
    if(!behind || (waiting && !news.both && !news.dropped && !news.unshared && this.dirty && this.counted))return news
    return {...news,...this.save(true),...(news.both?{both:true}:{}),...(news.dropped?{dropped:news.dropped}:{}),...(news.unshared?{unshared:true}:{})}
  }
  /** Whether another tab made this draft anonymous a moment ago, before its message arrived here. */
  hiddenElsewhere():boolean{
    try{
      // That tab may have thrown its draft away since. The tick is still known.
      const s=this.parse(this.store().getItem(this.key)),next=this.veil(this.draft,s?[s,...s.others??[]]:[])
      this.draft=next
      if(chosen(next,'anonymous')!=='yes')return false
      this.dirty=true
      return true
    }catch{return false}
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
      const published=!!p && over(p,d)
      if(!published && this.unpublished(p) && (this.dirty || this.failed || (p && (p.did===d.did || this.now()-p.at<60000)))){
        // Only an older version was published. This one is still a draft.
        return {...this.save(true),kept:true}
      }
      this.clear(p)
      return {...this.draft.did?this.save(true):{},cleared:!!d.body}
    }catch{this.failed=true;return {}}
  }

  /** Starts an empty page. Another draft may have joined one on which only the box was ticked. If whoever
   * ended that draft had not heard of the tick, it was meant for what comes next and stays. */
  private clear(p?:Published|null){
    const d=this.draft,still=active(d),early=typed(d)?this.early:still
    const ticks=Object.fromEntries(Object.entries(still).filter(([who,n])=>p && early[who]===n && n>(p.ticks?.[who]??0)))
    this.draft=this.blank();this.dirty=this.counted=this.failed=false;this.early={}
    if(!Object.keys(ticks).length)return
    this.draft=this.veil({...this.draft,did:random(12),clock:{},ticks,undone:{},picked:{anonymous:['yes',this.now()]}});this.dirty=true
  }
  /** What was published last from this browser. */
  private last():Published|null{
    try{return JSON.parse(this.store().getItem(this.done)??'null')}catch{return null}
  }
  /** Words added to a draft that was published without a name would give its writer away. Publishing it
   * counts as one more tick, so they stay without one until the writer, knowing of the story, undoes it. */
  private stayHidden(p:Published){
    return this.hear(p.did,!p.all && p.picked?.anonymous?.[0]==='yes'?{...p.ticks,[p.id]:1}:p.ticks)
  }
  /** Notes ticks of a story. True if they change something in this tab's draft. */
  private hear(did:string,ticks:Clock={}){
    const d=this.draft
    // Nothing new, as nearly always.
    if(includes(this.stories[did],ticks) && [d,...d.others??[]].every(v=>v.did!==did || includes(v.ticks,ticks)))return false
    const was=JSON.stringify(texts(this.draft))
    this.draft=this.veil(this.draft,[],{[did]:ticks})
    return JSON.stringify(texts(this.draft))!==was
  }
  /** Another tab wrote its list of ticks. This one may have written over it a moment later. */
  learn(raw:string|null,later=false):News{
    try{
      const heard=Object.fromEntries(Object.entries(JSON.parse(raw??'{}') as object).map(([did,t])=>[did,counts(t)])),was=JSON.stringify(texts(this.draft))
      this.draft=this.veil(this.draft,[],heard)
      if(JSON.stringify(texts(this.draft))===was || !this.draft.did)return {}
      this.dirty=true
      return later?{}:this.save()
    }catch{return {}}
  }
  /** Takes a published text out of this tab's draft. A late message can bring it back. False if nothing is left. */
  private unpublished(p:Published|null){
    const d=this.draft
    if(!p || !d.did || !d.body)return true
    // Discarded everywhere, with every version set aside. Nothing was added since.
    if(p.all && covers(p,d)){this.clear(p);return false}
    const others=(d.others??[]).filter(v=>submission(v)!==p.id)
    if(submission(d)===p.id){
      if(!others.length){this.clear(p);return false}
      this.promote(others,d)
    }else if(others.length!==(d.others??[]).length){this.draft={...d,others};this.bump();this.draft.at=d.at}
    this.stayHidden(p)
    return true
  }
  /** The story already published from this draft, as far as this browser was told. */
  before():string|null{
    const p=this.last()
    return p && !p.all && p.did===this.draft.did?p.id:null
  }
  /** Every draft held here. Some may have ended on another device long ago. */
  held():string[]{
    return [...new Set([this.draft.did,...(this.draft.others??[]).map(v=>v.did)])].filter((did):did is string=>!!did)
  }
  /** Drafts the server still has to be told about, oldest first. */
  pending():Published[]{
    let stored:Published[]=[]
    try{const list=JSON.parse(this.store().getItem(this.waiting)??'[]');if(Array.isArray(list))stored=list.filter(e=>typeof e?.did==='string')}catch{}
    return [...stored,...this.unsent.filter(e=>!stored.some(s=>s.id===e.id && s.at===e.at))]
  }
  private wait(list:Published[]){
    this.unsent=list
    try{
      if(list.length)this.store().setItem(this.waiting,JSON.stringify(list))
      else this.store().removeItem(this.waiting)
      this.unsent=[]
    }catch{}
  }
  /** Ticks the server may not know. A text can go before it was ever saved there. */
  untold():{stories:Stories,all:string}|null{
    try{
      const all=this.store().getItem(this.ticks)??'{}'
      return all===(this.store().getItem(this.told)??'{}')?null:{stories:Object.fromEntries(Object.entries(JSON.parse(all) as object).map(([did,t])=>[did,counts(t)])),all}
    }catch{return null}
  }
  tell(all:string){try{this.store().setItem(this.told,all)}catch{}}
  /** The server has it now. */
  acknowledge(end:Published){this.wait(this.pending().filter(e=>e.id!==end.id || e.at!==end.at))}
  sending():Sent{
    const d=this.draft
    return {aside:(d.others??[]).slice(0,12).map(v=>digest(v.body)),id:submission(d),did:d.did!,clock:{...d.clock},tagged:{...d.tagged},picked:{...d.picked},ticks:{...d.ticks},undone:{...d.undone},body:d.body,tags:[...d.tags??[]]}
  }
  /** Removes exactly what was published. Newer words and other versions stay. */
  published(sent:Sent){
    try{
      const store=this.store(),stored=this.parse(store.getItem(this.key)),d=stored??this.draft
      const equal=(v:Version|Draft)=>v.body===sent.body && sameTags(v.tags,sent.tags) && picks.every(k=>chosen(v,k)===(sent.picked[k]?.[0]??null))
      const gone=equal(d) || over(sent,d)
      const others=(d.others??[]).filter(v=>!equal(v))
      const seen:Published={aside:sent.aside,id:sent.id,did:sent.did,clock:{...sent.clock},tagged:sent.tagged,picked:sent.picked,ticks:sent.ticks,at:this.now()}
      if(gone){
        for(const [tab,n] of Object.entries(d.clock??{}))seen.clock[tab]=Math.max(seen.clock[tab]??0,n)
        seen.tagged=this.mergeTags({...d,tagged:sent.tagged},d).tagged
        seen.picked=this.mergePicks(sent.picked,d.picked)
      }
      // Tabs read this when the draft disappears, to tell what was published from what was not.
      try{store.setItem(this.done,JSON.stringify(seen))}catch{}
      this.counted=false
      if(!gone){
        if(others.length===(d.others??[]).length){this.sync();return}
        this.draft={...d,others};this.bump();this.draft.at=d.at
      }else if(others.length){
        this.promote(others,d);this.stayHidden(seen)
      }else{store.removeItem(this.key);this.clear();return}
      store.setItem(this.key,JSON.stringify(this.draft))
      this.dirty=this.counted=false
    }catch{}
  }

  /** Throws the draft away, with any version set aside. Other tabs learn it at once. It also waits here
   * until the server has it, because only that tells the other devices. */
  discardAll(){
    this.save()
    if(!this.draft.did)return
    const {id,did,clock,tagged,picked,ticks}=this.sending(),end:Published={id,did,clock,tagged,picked,ticks,at:this.now(),all:true}
    // A version set aside may be another story, with ticks of its own.
    const others=(this.draft.others??[]).map(v=>({...end,id:submission(v),did:v.did??did,ticks:v.ticks}))
    this.wait([...this.pending(),...others,end])
    try{
      this.store().setItem(this.done,JSON.stringify(end))
      this.store().removeItem(this.key)
    }catch{}
    this.clear()
  }
  /** The draft saved for this member on the server, and which drafts have ended there. */
  fromServer(saved:unknown,ended:Published[]):News{
    // Whatever waits in this tab or in storage comes first.
    let news=this.save()
    const known=[...ended,...this.pending()],mine=this.last()
    if(mine)known.push(mine)
    for(const p of known)news={...news,...this.end(p)}
    const s=saved?this.parse(JSON.stringify(saved)):null
    // Its ticks count even if the draft itself has ended.
    if(s && this.hear(s.did!,s.ticks) && this.draft.did)news={...news,...this.save(true)}
    if(s && !known.some(p=>s.others?.length?p.all && covers(p,s):submission(s)===p.id || over(p,s))){
      const {behind,...more}=this.take(s)
      news={...news,...more}
      for(const p of known)news={...news,...this.end(p)}
      if(this.draft.did)news={...news,...this.save(true)}
    }
    return news
  }
  /** Takes one published or discarded draft out of this tab. Newer words stay. */
  private end(p:Published):News{
    const d=this.draft
    if(!d.did)return {}
    const gone=submission(d)===p.id || over(p,d)
    // Versions that the page throwing it away never saw are kept.
    const others=p.all && covers(p,d)?[]:(d.others??[]).filter(v=>submission(v)!==p.id)
    if(!gone && others.length===(d.others??[]).length)return this.stayHidden(p)?this.save(true):{}
    if(gone && !others.length){
      try{this.store().setItem(this.done,JSON.stringify(p));this.store().removeItem(this.key)}catch{}
      const cleared=!!d.body
      this.clear(p)
      return {...this.draft.did?this.save(true):{},cleared}
    }
    if(gone)this.promote(others,d)
    else{this.draft={...d,others};this.bump();this.draft.at=d.at}
    this.stayHidden(p)
    return this.save(true)
  }

  /** Makes a set-aside version the draft. It keeps its age, so it never replaces words being typed now. */
  private promote([v,...others]:Version[],d:Draft){
    this.draft=this.become(v,{...d,others})
    this.bump()
    this.draft.at=v.at??0
  }
  private become(old:Version,d:Draft):Draft{
    // It may have been set aside when other mixes of tags were allowed.
    const v={...old,tags:this.clean(old.tags),ticks:most(old.ticks,active(d))}
    const now=this.now(),tagged:Tagged={...d.tagged}
    for(const t of new Set([...d.tags??[],...v.tags]))tagged[t]=[v.tags.includes(t)?1:0,Math.max(now,(tagged[t]?.[1]??0)+1)]
    const picked:Picked={...d.picked}
    // Swapping texts never puts a name on a draft that was going to be anonymous.
    // Sharing has to be allowed again for the text that is on screen now.
    const wanted={...v,anonymous:veiled(v)?'yes':null,sharing:null}
    for(const k of picks)if(chosen(d,k)!==(wanted[k]??null))picked[k]=[wanted[k]??null,Math.max(now,(picked[k]?.[1]??0)+1)]
    const {type,related,anonymous,sharing,...words}=v
    return this.veil({...this.blank(),...words,last:now,clock:d.clock,tagged,picked,others:d.others})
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
