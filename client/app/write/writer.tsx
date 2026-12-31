'use client'
import {useEffect,useRef,useState} from 'react'
import {api,type User} from '../model'
import {Auth,Back,Icon,Modal,useSession} from '../shell'
import {kindOf} from '../kinds'
import {KindPicker} from '../kind-picker'
import {record,edit,pasted,pasteShortcut,blocked,correction,type Version} from './typing'
import {chosen,SharedDraft,type News} from './shared-draft'
import {RemoteDraft,type SaveState} from './remote-draft'
import {Watermark} from './watermark'
import {Answering} from './answering'
import {Choices,ConfirmAnonymous} from './choices'
import {align,hear,listenFrom,settle,write,type Ear} from './voice'
import {TagPicker} from '../tag-picker'
import {cleanTags,tagNames} from '../tags'
type SpeechResult={isFinal:boolean,0:{transcript:string}}
type Recognition={
  lang:string,continuous:boolean,interimResults:boolean,start():void,stop():void,abort():void,
  onstart?:()=>void,
  onresult:(e:{resultIndex:number,results:ArrayLike<SpeechResult>})=>void,
  onerror:(e:{error:string})=>void,onend:()=>void
}
function engine(){
  const w=window as Window & {SpeechRecognition?:new()=>Recognition,webkitSpeechRecognition?:new()=>Recognition}
  return w.SpeechRecognition || w.webkitSpeechRecognition
}
export function WritePage({user}:{user:User|null}){
  return user?<Writer key={user.id} user={user}/>:<><Back/><Auth action={{kind:'write'}} close={()=>location.replace('/')}/></>
}
function Writer({user}:{user:User}){
  const {signIn}=useSession()
  // Every read and write of the saved draft goes through this. It never replaces newer words.
  const [shared]=useState(()=>new SharedDraft(user.id,()=>localStorage,cleanTags))
  const area=useRef<HTMLTextAreaElement>(null)
  const recognition=useRef<Recognition|null>(null)
  const ear=useRef<Ear|null>(null)
  const spokenLang=useRef('en-IN')
  const timer=useRef<number|undefined>(undefined)
  // The private copy on the server, so the draft is there on other devices too.
  const remote=useRef<RemoteDraft>(null)
  const done=useRef(false)
  // While publishing, this tab keeps showing what it sent.
  const sending=useRef(false)
  const [text,setText]=useState('')
  const [ready,setReady]=useState(false)
  const [tags,setTags]=useState<string[]>([])
  const [kind,setKind]=useState<string|null>(null)
  const [answering,setAnswering]=useState<string|null>(null)
  const [anonymous,setAnonymous]=useState(false)
  const [sharing,setSharing]=useState(false)
  const [confirming,setConfirming]=useState(false)
  // An earlier attempt went through, with other choices or without the newest words.
  const [already,setAlready]=useState<{id:string,text:string,again?:boolean,kept?:boolean}|null>(null)
  // A story to answer, while the draft already here is about something else.
  const [offered,setOffered]=useState<string|null>(null)
  const [lost,setLost]=useState(false)
  const [discarding,setDiscarding]=useState(false)
  const [composing,setComposing]=useState(false)
  const [saved,setSaved]=useState<SaveState>('idle')
  const [others,setOthers]=useState<Version[]>([])
  const [supported,setSupported]=useState(false)
  const [listening,setListening]=useState(false)
  // From the first dictated words until the draft is published or emptied.
  const [spoken,setSpoken]=useState(false)
  const [partial,setPartial]=useState('')
  const [lang,setLang]=useState('en-IN')
  const [message,setMessage]=useState('')
  const [storageError,setStorageError]=useState(false)
  const [busy,setBusy]=useState(false)
  const [restored,setRestored]=useState(false)
  // Another account signed in from a different tab. This draft must not become theirs.
  const [switched,setSwitched]=useState(false)
  const count=[...text.trim()].length
  function save(){
    clearTimeout(timer.current)
    if(done.current || (sending.current && !shared.dirty))return
    show(shared.save())
    remote.current?.changed()
  }
  function show(news:News){
    const d=shared.draft
    setText(d.body);setSpoken(d.used_voice);setTags(d.tags??[]);setOthers(d.others??[]);setKind(kindOf(chosen(d,'type')));setAnswering(chosen(d,'related'));setAnonymous(chosen(d,'anonymous')==='yes');if(chosen(d,'anonymous')!=='yes')setConfirming(false);setSharing(chosen(d,'sharing')==='yes');setStorageError(shared.failed)
    const unshared='“let Scarr share this story” is off now. tick it again if you want it for this text.'
    if(news.both)setMessage('this draft was changed in two places at once. both versions are kept.'+(news.unshared?' '+unshared:''))
    else if(news.unshared)setMessage('this draft was changed in two places at once. '+unshared)
    else if(news.dropped)setMessage('a post has one topic and one detail. left out: '+news.dropped.map(t=>tagNames[t]).join(', '))
    else if(news.kept)setMessage('an earlier version of this draft was published or cleared somewhere else. your newer words are kept.')
    else if(news.cleared)setMessage('this draft was already published or discarded. published stories are on your profile.')
  }
  function schedule(){
    clearTimeout(timer.current)
    timer.current=window.setTimeout(save,250)
  }
  function reject(e:{preventDefault():void}){
    e.preventDefault()
    record(shared.draft,'p');shared.mark();schedule()
    setMessage('pasting is off here. type it out or use dictate.')
  }
  /** Keeps which story this one answers. Only its ID, never its words. */
  function answer(id:string|null){
    setOffered(null);setLost(false);shared.pick('related',id);setAnswering(id);save()
  }
  function choose(key:'anonymous'|'sharing',on:boolean){
    shared.pick(key,on?'yes':null);(key==='anonymous'?setAnonymous:setSharing)(on);save()
  }
  useEffect(()=>{
    const el=area.current!
    show(shared.sync())
    setRestored(!!shared.draft.body)
    const draft=remote.current=new RemoteDraft(shared,api,news=>{
      if(done.current || sending.current)return
      show(news)
      if(shared.draft.body)setRestored(true)
    },setSaved)
    void draft.sync().then(()=>{
      if(!here)return
      // Read once and taken out of the address, so a reload never adds back a removed connection.
      const asked=new URLSearchParams(location.search),from=asked.get('from')
      if(!from)return
      // A follow-up to one's own anonymous story starts anonymous as well.
      if(asked.get('anonymous')==='1')choose('anonymous',true)
      history.replaceState(history.state,'','/write')
      if(!/^[0-9a-f-]{36}$/.test(from) || chosen(shared.draft,'related')===from)return
      if(shared.draft.body.trim())setOffered(from)
      else answer(from)
    })
    const online=()=>{void draft.sync()}
    window.addEventListener('online',online)
    // Another tab wrote or cleared the draft. Dictation and publishing catch up when they end.
    function changed(e:StorageEvent){
      const busy=!!recognition.current || sending.current
      // Heard at any time, because this tab may just have written over it.
      if(e.key===shared.ticks && !done.current)return show(shared.learn(e.newValue,busy))
      if((e.key!==shared.key && e.key!==shared.done) || done.current || busy)return
      show(e.key===shared.key?shared.receive(e.newValue):shared.sync())
    }
    setSupported(!!engine() && window.isSecureContext)
    setReady(true)
    // React's synthetic beforeinput does not consistently expose inputType.
    function before(event:Event){
      const e=event as InputEvent
      if(!e.cancelable)return
      // Browsers that give no text here are checked again once it changes.
      if(blocked.test(e.inputType) || (e.inputType==='insertReplacementText' && e.data && !correction(e.data)))reject(e)
    }
    let away=false,here=true
    // Signing out alone is handled when publishing, which then asks to sign in.
    function whoAmI(){
      api<{user:User|null}>('/auth/me').then(r=>{if(here)setSwitched(!!r.user && r.user.id!==user.id)}).catch(()=>{})
    }
    function lost(){
      if(!away){away=true;record(shared.draft,'f')}
      save()
      // This device may be put away now.
      void draft.sync()
    }
    function back(){
      if(!away)return
      away=false
      if(!recognition.current && !done.current && !sending.current)show(shared.sync())
      record(shared.draft,'g');schedule()
      whoAmI()
      if(!recognition.current && !done.current && !sending.current)draft.refresh()
    }
    // Leaving already saved this tab. A later save could undo work from another one.
    function hide(){
      if(ear.current){shared.touch();settle(ear.current,shared.draft,spokenLang.current)}
      if(!away || ear.current)save()
    }
    function visibility(){if(document.hidden)lost();else if(document.hasFocus())back()}
    el.addEventListener('beforeinput',before)
    window.addEventListener('blur',lost)
    window.addEventListener('focus',back)
    window.addEventListener('pagehide',hide)
    window.addEventListener('storage',changed)
    document.addEventListener('visibilitychange',visibility)
    return ()=>{
      here=false
      hide()
      draft.close()
      window.removeEventListener('online',online)
      const r=recognition.current
      recognition.current=null
      r?.abort()
      el.removeEventListener('beforeinput',before)
      window.removeEventListener('blur',lost)
      window.removeEventListener('focus',back)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('storage',changed)
      document.removeEventListener('visibilitychange',visibility)
    }
  },[shared])

  function change(e:React.ChangeEvent<HTMLTextAreaElement>){
    const input=e.nativeEvent as InputEvent
    const el=e.currentTarget
    const d=shared.draft
    if(blocked.test(input.inputType)){el.value=d.body;reject(e);return}
    const next=el.value
    if([...next].length>5000){el.value=d.body;setMessage('5,000 characters is the limit');return}
    if(pasted(d.body,next,input.inputType)){el.value=d.body;reject(e);return}
    setMessage('')
    shared.touch()
    edit(d,next,input.inputType)
    setText(next);setSpoken(d.used_voice);schedule()
  }
  function mic(){
    if(recognition.current){recognition.current.stop();return}
    const Speech=engine()
    if(!Speech || !supported){setMessage('voice input needs a supported browser on HTTPS or localhost. typing still works.');return}
    const r=new Speech()
    // Chrome on Android repeats earlier phrases when it listens continuously.
    r.lang=lang;r.continuous=!/Android/i.test(navigator.userAgent);r.interimResults=true
    recognition.current=r
    const heard=ear.current=listenFrom()
    spokenLang.current=lang
    setMessage('');setListening(true)
    let committed=0,stopping=false,problem='',began=Date.now(),lastWords=Date.now(),failures=0
    const stop=r.stop.bind(r)
    r.stop=()=>{stopping=true;stop()}
    r.onresult=e=>{
      if(recognition.current!==r)return
      let pending='',all=''
      const before=committed
      for(let i=committed;i<e.results.length;i++)all+=' '+e.results[i][0].transcript
      shared.touch()
      hear(heard,shared.draft,all)
      lastWords=Date.now();failures=0
      for(let i=committed;i<e.results.length;i++){
        const result=e.results[i]
        const words=result[0].transcript.trim()
        if(!result.isFinal){pending+=' '+words;continue}
        committed=i+1
        if(!words)continue
        const d=shared.draft
        shared.touch()
        if(!write(heard,d,words,lang)){setMessage('the last phrase won’t fit. shorten your draft.');r.stop();break}
        save()
        requestAnimationFrame(()=>{if(area.current)area.current.scrollTop=area.current.scrollHeight})
      }
      if(committed>before)align(heard,pending)
      setPartial(pending)
    }
    function finish(){
      if(heard.open){shared.touch();settle(heard,shared.draft,lang)}
      ear.current=recognition.current=null
      save();show(shared.sync())
      setListening(false);setPartial('')
      if(problem)setMessage(problem)
      // Lets the browser underline words to check. Phones would open the keyboard.
      if(matchMedia('(pointer: fine)').matches)requestAnimationFrame(()=>area.current?.focus())
    }
    r.onend=()=>{
      if(recognition.current!==r)return
      setPartial('')
      // Browsers stop listening after a silence. Someone who paused to think is not finished.
      if(Date.now()-began<1000)failures++
      if(!stopping && !problem && failures<4 && Date.now()-lastWords<60000){
        committed=0;heard.heard=0;heard.pauses=[];began=Date.now()
        window.setTimeout(()=>{
          if(recognition.current!==r)return
          if(stopping){finish();return}
          try{r.start()}catch{problem='dictation stopped. choose dictate to go on.';finish()}
        },150)
        return
      }
      if(!stopping && !problem)problem='dictation stopped after a quiet minute. choose dictate to go on.'
      finish()
    }
    r.onerror=e=>{
      if(recognition.current!==r || e.error==='no-speech' || (stopping && e.error==='aborted'))return
      problem=/not-allowed/.test(e.error)?'allow microphone access to dictate.':e.error==='language-not-supported'?'your browser can’t listen in this language. choose another one.':
        'couldn’t hear you. check your mic and connection, then try again.'
      if(e.error==='unavailable')finish()
    }
    try{r.start()}catch{r.onerror({error:'unavailable'})}
  }
  async function publish(hidden=anonymous,separate=false){
    // Confirmed without a name, but another tab has just put the name back. Ask again instead.
    if(hidden!==anonymous || hidden!==(chosen(shared.draft,'anonymous')==='yes')){show({});return}
    if(busy || listening || count<80 || count>5000)return
    if(!hidden && shared.hiddenElsewhere()){
      show(shared.sync());setMessage('you chose to post this anonymously in another tab. check the box, then publish again.');return
    }
    setConfirming(false);setBusy(true);setMessage('');setLost(false)
    // Exactly what is on screen is sent. The same draft and text always have the same ID, so
    // trying again after a lost answer, or from another tab, opens the first post.
    const {body,keystroke_log,used_voice,voice_log=[],tags=[]}=shared.draft
    const sent=shared.sending()
    if(shared.dirty)save()
    sending.current=true;remote.current?.hold()
    try{
      const post=await api<{id:string}>('/posts','POST',{submission_id:sent.id,body,keystroke_log,used_voice,tags,
        experience_type:kindOf(chosen(shared.draft,'type')),related_to:chosen(shared.draft,'related'),
        // What the page shows, so nobody publishes under a name they thought was hidden.
        anonymous,allow_sharing:sharing,
        // Lets the server find an earlier attempt from this draft, also after its tags were changed.
        draft:{id:sent.did,after:shared.before(),separate,undone:sent.undone},
        // Lets the server drop its copy of this draft in the same step.
        draft_end:{aside:sent.aside,id:sent.id,did:sent.did,clock:sent.clock,tagged:sent.tagged,picked:sent.picked,ticks:sent.ticks,at:Date.now()},...(used_voice?{voice_log}:{})})
      done.current=true;remote.current?.close()
      // Another tab may have added to the draft meanwhile. Clear only what was published.
      shared.published(sent)
      location.replace('/post/'+post.id)
    }catch(e){
      const {code,latest:made}=e as {code?:string,latest?:{id?:string,same_words?:boolean,allows_sharing?:boolean}}
      const earlier=(code==='published_as' || code==='draft_published') && !!made?.id
      if(earlier)setAlready({id:made.id!,kept:!made.same_words,again:code==='draft_published' && !made.same_words,
        text:(e as Error).message+(made.same_words?'':code==='published_as'?' Your newer words are safe in your draft.':' They are safe in your draft.')+(sharing && !made.allows_sharing?' Scarr can’t share that story. You can allow it on the story itself.':'')})
      // Nothing in this draft is missing from the story, so it is finished.
      if(earlier && made.same_words){done.current=true;remote.current?.close();shared.published(sent);return}
      sending.current=false
      setBusy(false)
      // Catches up with what other tabs did meanwhile.
      show(shared.sync());remote.current?.release()
      if(earlier)return
      // Loads the choice made elsewhere, so the box shows it.
      if(code==='draft_changed')remote.current?.refresh()
      if(code==='original_gone')setLost(true)
      if((e as {status:number}).status===401)signIn({kind:'resume',id:user.id})
      else if(code==='other_account'){setSwitched(true);signIn({kind:'resume',id:user.id,switched:true})}
      else setMessage((e as Error).message)
    }
  }
  return <>
    <Back/>
    <section className="writer">
      <h1>write something</h1>
      <p>no pasting, just type what happened. you can also dictate, then fix any word the mic got wrong.</p>
      {switched && <p className="switched" role="alert">A different account is signed in now. This draft belongs to @{user.username} and is safe on this device. <button onClick={()=>signIn({kind:'resume',id:user.id,switched:true})}>Sign in as @{user.username}</button></p>}
      {offered && <div className="answering offer"><p>You already have an unfinished draft. Connect it to the story you just read, or leave it as it is?</p>
        <div className="row"><button onClick={()=>answer(offered)}>Connect this draft</button><button onClick={()=>setOffered(null)}>Leave it</button></div></div>}
      {answering && !offered && <Answering id={answering} anonymous={anonymous} disabled={busy} remove={()=>answer(null)}/>}
      <div className="sheet">
      <textarea ref={area} aria-label="your experience" rows={11}
        onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
        readOnly={listening || busy || !ready} lang={lang} autoComplete="off" autoCorrect="on" spellCheck autoCapitalize="sentences"
        value={text} onChange={change} onPaste={reject} onDrop={reject} onDragOver={e=>e.preventDefault()}
        onKeyDown={e=>{if(pasteShortcut(e))reject(e)}}/>
      {ready && !text && !composing && !listening && <Watermark/>}
      </div>
      {(listening || spoken) && <p className="checkNote">check your punctuation and spelling before you publish.</p>}
      <div className="row controls">
        <button onClick={mic} aria-pressed={listening} disabled={busy || !ready}><Icon name={listening?'stop':'mic'}/>{listening?'stop':'dictate'}</button>
        <select aria-label="speech language" value={lang} onChange={e=>setLang(e.target.value)} disabled={listening || busy}>
          <option value="en-IN">English (IN)</option><option value="en-US">English (US)</option>
          <option value="te-IN">తెలుగు</option><option value="hi-IN">हिन्दी</option><option value="ta-IN">தமிழ்</option><option value="kn-IN">ಕನ್ನಡ</option>
        </select>
        <small>{count} / 5000</small>
      </div>
      <KindPicker value={kind} disabled={busy || !ready} onChange={next=>{shared.pick('type',next);setKind(next);schedule()}}/>
      <TagPicker value={tags} disabled={busy || !ready} onChange={next=>{shared.setTags(next);setTags(next);schedule()}}/>
      {listening && <p aria-live="polite">{partial || 'listening… take your time, pauses are fine.'}</p>}
      {others.map((v,i)=><section key={i+v.body} className="versions"><h2>Another version of this draft</h2>
        <p>It was changed in two places at once. Your text above and this version are both saved.</p>
        <blockquote dir="auto">{v.body}</blockquote>{!!v.tags.length && <p>Tags: {v.tags.map(t=>tagNames[t]??t).join(', ')}</p>}
        <div className="row"><button disabled={busy || listening} onClick={()=>{shared.choose(i);save();setMessage('')}}>Use this version</button>
          <button disabled={busy || listening} onClick={()=>{if(window.confirm('Delete this version? You can’t undo this.')){shared.discard(i);save();setMessage('')}}}>Delete this version</button></div></section>)}
      <p className="feedback" role="status">{message || (count<80?(80-count)+' more characters to publish':'ready to publish')}
        {lost && <button className="inlineAction" onClick={()=>{answer(null);if(anonymous)setConfirming(true);else void publish()}}>Publish without the connection</button>}</p>
      <Choices user={user} anonymous={anonymous} sharing={sharing} disabled={busy || !ready} change={choose}/>
      <div className="row publish">
        <div className="saveState"><small data-state={saved}>{saved==='saving'?'Saving…':saved==='undone'?<span role="status">Discarded here, but not on your other devices yet. <button onClick={()=>void remote.current?.sync()}>Retry</button></span>:saved==='failed'?<span role="status">{storageError?'Failed to save. Keep this page open.':'Failed to save online. It’s kept on this device.'} <button onClick={()=>void remote.current?.sync()}>Retry</button></span>:
          saved==='saved'?(restored && text?'Draft restored · Saved':'Saved'):'Drafts save by themselves, only you can see them'}</small>
          {(text || !!others.length) && <button disabled={busy || listening} onClick={()=>setDiscarding(true)}>discard draft</button>}</div>
        <button className="primary" disabled={busy || listening || count<80 || count>5000} onClick={()=>anonymous?setConfirming(true):void publish()}>{busy?'publishing…':anonymous?'publish anonymously':'publish'}</button>
      </div>
      <p className="fineprint">posts are public, also anonymous ones: anyone can read them without an account, and Google and other search engines can show them. you can edit one for 30 minutes after publishing. we store key categories, timing and the length of spoken pauses for the score. dictation adds text at the end with commas and full stops, and may send audio to your browser’s speech service. Scarr saves no audio. your browser underlines words that may be misspelled.</p>
    </section>
    {confirming && anonymous && <ConfirmAnonymous user={user} opening={[...text.trim()].length>110?[...text.trim()].slice(0,110).join('').replace(/\s+\S*$/u,'')+'…':text.trim()} close={()=>setConfirming(false)} publish={()=>void publish(true)}/>}
    {already && <Modal title="Already published" close={already.kept?()=>setAlready(null):undefined}><p>{already.text}</p>
      <div className="row">{already.again && <button onClick={()=>{setAlready(null);void publish(anonymous,true)}}>Publish as a separate story</button>}
        <button className="primary" onClick={()=>location.replace('/post/'+already.id)}>Open the story</button></div></Modal>}
    {discarding && <Modal title="discard this draft?" close={()=>setDiscarding(false)}>
      <p>Your unpublished words will be deleted here and on your other devices. You can’t undo this.</p>
      <div className="row"><button onClick={()=>setDiscarding(false)}>keep writing</button>
        <button className="primary danger" onClick={()=>{setDiscarding(false);clearTimeout(timer.current);setRestored(false);setMessage('');void remote.current?.discard()}}>discard draft</button></div>
    </Modal>}
  </>
}
