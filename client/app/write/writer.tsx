'use client'
import {useEffect,useRef,useState} from 'react'
import {api,type User} from '../model'
import {Auth,Back,Icon,useSession} from '../shell'

import {record,edit,pasted,pasteShortcut,blocked,correction,type Version} from './typing'
import {SharedDraft,type News} from './shared-draft'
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
  const done=useRef(false)
  // While publishing, this tab keeps showing what it sent.
  const sending=useRef(false)
  const [text,setText]=useState('')
  const [ready,setReady]=useState(false)
  const [tags,setTags]=useState<string[]>([])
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
  }
  function show(news:News){
    const d=shared.draft
    setText(d.body);setSpoken(d.used_voice);setTags(d.tags??[]);setOthers(d.others??[]);setStorageError(shared.failed)
    if(news.both)setMessage('this draft was changed in two tabs at once. both versions are kept.')
    else if(news.dropped)setMessage('a post has one topic and one detail. left out: '+news.dropped.map(t=>tagNames[t]).join(', '))
    else if(news.kept)setMessage('an earlier version of this draft was published or cleared in another tab. your newer words are kept.')
    else if(news.cleared)setMessage('this draft was published or cleared in another tab')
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
  useEffect(()=>{
    const el=area.current!
    show(shared.sync())
    setRestored(!!shared.draft.body)
    // Another tab wrote or cleared the draft. Dictation and publishing catch up when they end.
    function changed(e:StorageEvent){
      if((e.key!==shared.key && e.key!==shared.done) || done.current || recognition.current || sending.current)return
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
    }
    function back(){
      if(!away)return
      away=false
      if(!recognition.current && !done.current && !sending.current)show(shared.sync())
      record(shared.draft,'g');schedule()
      whoAmI()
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
  async function publish(){
    if(busy || listening || count<80 || count>5000)return
    setBusy(true);setMessage('')
    // Exactly what is on screen is sent. The same draft and text always have the same ID, so
    // trying again after a lost answer, or from another tab, opens the first post.
    const {body,keystroke_log,used_voice,voice_log=[],tags=[]}=shared.draft
    const sent=shared.sending()
    if(shared.dirty)save()
    sending.current=true
    try{
      const post=await api<{id:string}>('/posts','POST',{submission_id:sent.id,body,keystroke_log,used_voice,tags,...(used_voice?{voice_log}:{})})
      done.current=true
      // Another tab may have added to the draft meanwhile. Clear only what was published.
      shared.published(sent)
      location.replace('/post/'+post.id)
    }catch(e){
      sending.current=false
      setBusy(false)
      // Catches up with what other tabs did meanwhile.
      show(shared.sync())
      if((e as {status:number}).status===401)signIn({kind:'resume',id:user.id})
      else if((e as {code?:string}).code==='other_account'){setSwitched(true);signIn({kind:'resume',id:user.id,switched:true})}
      else setMessage((e as Error).message)
    }
  }
  return <>
    <Back/>
    <section className="writer">
      <h1>write something</h1>
      <p>no pasting, just type what happened. you can also dictate, then fix any word the mic got wrong.</p>
      {switched && <p className="switched" role="alert">A different account is signed in now. This draft belongs to @{user.username} and is safe on this device. <button onClick={()=>signIn({kind:'resume',id:user.id,switched:true})}>Sign in as @{user.username}</button></p>}
      <textarea ref={area} aria-label="your experience" placeholder="what happened?" rows={11}
        readOnly={listening || busy || !ready} lang={lang} autoComplete="off" autoCorrect="on" spellCheck autoCapitalize="sentences"
        value={text} onChange={change} onPaste={reject} onDrop={reject} onDragOver={e=>e.preventDefault()}
        onKeyDown={e=>{if(pasteShortcut(e))reject(e)}}/>
      {(listening || spoken) && <p className="checkNote">check your punctuation and spelling before you publish.</p>}
      <div className="row controls">
        <button onClick={mic} aria-pressed={listening} disabled={busy || !ready}><Icon name={listening?'stop':'mic'}/>{listening?'stop':'dictate'}</button>
        <select aria-label="speech language" value={lang} onChange={e=>setLang(e.target.value)} disabled={listening || busy}>
          <option value="en-IN">English (IN)</option><option value="en-US">English (US)</option>
          <option value="te-IN">తెలుగు</option><option value="hi-IN">हिन्दी</option><option value="ta-IN">தமிழ்</option><option value="kn-IN">ಕನ್ನಡ</option>
        </select>
        <small>{count} / 5000</small>
      </div>
      <TagPicker value={tags} disabled={busy || !ready} onChange={next=>{shared.setTags(next);setTags(next);schedule()}}/>
      {listening && <p aria-live="polite">{partial || 'listening… take your time, pauses are fine.'}</p>}
      {others.map((v,i)=><section key={i+v.body} className="versions"><h2>Another version of this draft</h2>
        <p>It was changed in two tabs at once. Your text above and this version are both saved.</p>
        <blockquote dir="auto">{v.body}</blockquote>{!!v.tags.length && <p>Tags: {v.tags.map(t=>tagNames[t]??t).join(', ')}</p>}
        <div className="row"><button disabled={busy || listening} onClick={()=>{shared.choose(i);save();setMessage('')}}>Use this version</button>
          <button disabled={busy || listening} onClick={()=>{if(window.confirm('Delete this version? You can’t undo this.')){shared.discard(i);save();setMessage('')}}}>Delete this version</button></div></section>)}
      <p className="feedback" role="status">{message || (count<80?(80-count)+' more characters to publish':'ready to publish')}</p>
      <div className="row publish">
        <small>{storageError?'local saving unavailable':restored?'draft restored on this device':'draft saves on this device'}</small>
        <button className="primary" disabled={busy || listening || count<80 || count>5000} onClick={publish}>{busy?'publishing…':'publish'}</button>
      </div>
      <p className="fineprint">posts are public. you can edit one for 30 minutes after publishing. we store key categories, timing and the length of spoken pauses for the score. dictation adds text at the end with commas and full stops, and may send audio to your browser’s speech service. Scarr saves no audio. your browser underlines words that may be misspelled.</p>
    </section>
  </>
}
