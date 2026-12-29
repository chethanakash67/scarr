import type {Draft} from './typing'
import type {News,Published,SharedDraft} from './shared-draft'

// `undone`: a draft was discarded here, but the server could not be told yet.
export type SaveState='idle'|'saving'|'saved'|'failed'|'undone'
type Saved={revision:number,draft:unknown,ended:Published[]}
type Send=<T>(path:string,method?:string,data?:unknown)=>Promise<T>
const sorted=(o:object={})=>Object.entries(o).sort(([a],[b])=>a<b?-1:1)
/** Tells whether two copies hold the same work, whatever order their fields are in. */
function mark(shared:SharedDraft,d:Draft|null){
  return d?.did?JSON.stringify([d.did,sorted(d.clock),sorted(d.tagged),sorted(d.picked),d.body,shared.texts(d),d.keystroke_log.length]):''
}
/** What is saved online: the words, choices and timings needed to publish. Deleted text stays in this browser. */
function content(d:Draft){
  const {cleared,run,...rest}=d
  return d.did?rest:null
}

/** Keeps the member's draft on the server in step with this browser, about a second after the last change. */
export class RemoteDraft{
  private revision=0
  private loaded=false
  private busy=false
  private again=false
  private held=false
  private closed=false
  private known=''
  private timer:ReturnType<typeof setTimeout>|undefined
  private shared:SharedDraft
  private send:Send
  private news:(n:News)=>void
  private state:(s:SaveState)=>void
  private delay:number
  constructor(shared:SharedDraft,send:Send,news:(n:News)=>void,state:(s:SaveState)=>void,delay=1000){
    this.shared=shared;this.send=send;this.news=news;this.state=state;this.delay=delay
  }
  /** Something changed here. Waits for a pause in the writing. */
  changed(){
    if(this.closed)return
    clearTimeout(this.timer)
    if(!this.held)this.timer=setTimeout(()=>void this.sync(),this.delay)
  }
  private take(s:Saved){
    this.revision=s.revision;this.known=mark(this.shared,s.draft as Draft|null);this.loaded=true
    this.news(this.shared.fromServer(s.draft,s.ended))
  }
  /** Tells the server what was discarded here, before anything is loaded or saved. Otherwise it would
   * hand the same draft back. Saying it twice changes nothing. */
  private async flush(){
    const news=this.shared.untold()
    if(news){
      try{await this.send('/me/draft/ticks','POST',{stories:news.stories})}
      catch(e){if((e as {status?:number}).status!==400)throw e}
      this.shared.tell(news.all)
    }
    for(const end of this.shared.pending()){
      try{await this.send('/me/draft/discard','POST',end)}
      // It can never be understood, so it must not hold up everything after it.
      catch(e){if((e as {status?:number}).status!==400)throw e}
      this.shared.acknowledge(end)
    }
  }
  private failed(e:unknown){
    // Another account is signed in now. The page says so itself.
    if(!this.closed)this.state((e as {code?:string}).code==='other_account'?'idle':this.shared.pending().length && !this.shared.draft.did?'undone':'failed')
  }
  /** Someone came back to this page. Another device may have gone on writing. */
  refresh(){
    if(this.closed || this.held || this.busy)return
    this.loaded=false
    void this.sync()
  }
  /** Loads once, then sends what the server does not have yet. */
  async sync(){
    clearTimeout(this.timer)
    if(this.closed || this.held)return
    if(this.busy){this.again=true;return}
    this.busy=true
    try{
      await this.flush()
      if(this.closed)return
      if(!this.loaded){
        const ask=new URLSearchParams(this.shared.held().slice(0,20).map(did=>['did',did]))
        const saved=await this.send<Saved>('/me/draft'+(ask.size?'?'+ask:''))
        if(this.closed)return
        this.take(saved)
      }
      // Each round either saves or takes in what another device saved first.
      for(let i=0;i<6 && !this.closed && !this.held;i++){
        // A draft may have been thrown away while this was loading or saving.
        await this.flush()
        if(this.closed || this.held)break
        const now=mark(this.shared,this.shared.draft)
        if(now===this.known){this.state(now?'saved':'idle');return}
        this.state('saving')
        try{
          const {revision}=await this.send<{revision:number}>('/me/draft','PUT',{base:this.revision,draft:content(this.shared.copy())})
          this.revision=revision;this.known=now
        }catch(e){
          const {code,latest}=e as {code?:string,latest?:Saved}
          if(code!=='draft_changed' || !latest || this.closed)throw e
          this.take(latest)
        }
        if(this.again){this.again=false;continue}
      }
      if(!this.closed && !this.held)this.state(mark(this.shared,this.shared.draft)===this.known?'saved':'failed')
    }catch(e){this.failed(e)}
    finally{this.busy=false;this.again=false}
  }
  /** Nothing is saved while a story is being published. */
  hold(){this.held=true;clearTimeout(this.timer)}
  release(){this.held=false;this.changed()}
  async discard(){
    this.shared.discardAll()
    this.news({})
    try{
      await this.flush()
      // Something new may have been started meanwhile. Saving it says how that went.
      if(!this.shared.draft.did){this.known='';this.state('idle')}
    }catch(e){this.failed(e)}
  }
  close(){this.closed=true;clearTimeout(this.timer)}
}
