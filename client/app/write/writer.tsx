'use client'
import {useEffect,useRef,useState} from 'react'
import {api,type User} from '../model'
import {Auth,Back,Icon,useSession} from '../shell'

import {empty,record,edit,pasted,pasteShortcut,blocked,correction} from './typing'
import {align,hear,listenFrom,settle,write,type Ear} from './voice'
import {TagPicker} from '../tag-picker'
import {cleanTags} from '../tags'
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
  const key='longhand:v1:'+user.id
  const draft=useRef(empty())
  const area=useRef<HTMLTextAreaElement>(null)
  const recognition=useRef<Recognition|null>(null)
  const ear=useRef<Ear|null>(null)
  const spokenLang=useRef('en-IN')
  const timer=useRef<number|undefined>(undefined)
  const done=useRef(false)
  // Set when storage refused a save, so this tab holds the only copy.
  const unsaved=useRef(false)
  const [text,setText]=useState('')
  const [ready,setReady]=useState(false)
  const [tags,setTags]=useState<string[]>([])
  const [supported,setSupported]=useState(false)
  const [listening,setListening]=useState(false)
  const [partial,setPartial]=useState('')
  const [lang,setLang]=useState('en-IN')
  const [message,setMessage]=useState('')
  const [storageError,setStorageError]=useState(false)
  const [busy,setBusy]=useState(false)
  const [restored,setRestored]=useState(false)
  const count=[...text.trim()].length
  function save(){
    clearTimeout(timer.current)
    if(done.current)return
    try {
      if(!draft.current.body && !draft.current.keystroke_log.length && !draft.current.tags?.length)localStorage.removeItem(key)
      else localStorage.setItem(key,JSON.stringify(draft.current))
      unsaved.current=false;setStorageError(false)
    } catch {unsaved.current=true;setStorageError(true)}
  }
  function schedule(){
    clearTimeout(timer.current)
    timer.current=window.setTimeout(save,250)
  }
  function reject(e:{preventDefault():void}){
    e.preventDefault()
    record(draft.current,'p');schedule()
    setMessage('pasting is off here. type it out or use dictate.')
  }
  useEffect(()=>{
    const el=area.current!
    // Every tab shares one saved draft. Take it over instead of overwriting it.
    function adopt(){
      try{
        const d=JSON.parse(localStorage.getItem(key)||'null')
        const valid=d && typeof d.body==='string' && Array.isArray(d.keystroke_log)
        draft.current=valid?d:empty()
        draft.current.tags=cleanTags(draft.current.tags??draft.current.tag)
        delete draft.current.tag
        setText(draft.current.body);setTags(draft.current.tags)
        return draft.current.body
      }catch{setStorageError(true);return ''}
    }
    setRestored(!!adopt())
    function shared(e:StorageEvent){
      if(e.key!==key || done.current || recognition.current || unsaved.current)return
      clearTimeout(timer.current)
      const before=draft.current.body
      if(before && !adopt())setMessage('this draft was published or cleared in another tab')
      else adopt()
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
    let away=false
    function lost(){
      if(!away){away=true;record(draft.current,'f')}
      save()
    }
    function back(){
      if(!away)return
      away=false
      if(!recognition.current && !done.current && !unsaved.current)adopt()
      record(draft.current,'g');schedule()
    }
    // Leaving already saved this tab. A later save could undo work from another one.
    function hide(){
      if(ear.current)settle(ear.current,draft.current,spokenLang.current)
      if(!away || ear.current)save()
    }
    function visibility(){if(document.hidden)lost();else if(document.hasFocus())back()}
    el.addEventListener('beforeinput',before)
    window.addEventListener('blur',lost)
    window.addEventListener('focus',back)
    window.addEventListener('pagehide',hide)
    window.addEventListener('storage',shared)
    document.addEventListener('visibilitychange',visibility)
    return ()=>{
      hide()
      const r=recognition.current
      recognition.current=null
      r?.abort()
      el.removeEventListener('beforeinput',before)
      window.removeEventListener('blur',lost)
      window.removeEventListener('focus',back)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('storage',shared)
      document.removeEventListener('visibilitychange',visibility)
    }
  },[key])

  function change(e:React.ChangeEvent<HTMLTextAreaElement>){
    const input=e.nativeEvent as InputEvent
    const el=e.currentTarget
    const d=draft.current
    if(blocked.test(input.inputType)){el.value=d.body;reject(e);return}
    const next=el.value
    if([...next].length>5000){el.value=d.body;setMessage('5,000 characters is the limit');return}
    if(pasted(d.body,next,input.inputType)){el.value=d.body;reject(e);return}
    setMessage('')
    edit(d,next,input.inputType)
    setText(next);schedule()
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
      hear(heard,draft.current,all)
      lastWords=Date.now();failures=0
      for(let i=committed;i<e.results.length;i++){
        const result=e.results[i]
        const words=result[0].transcript.trim()
        if(!result.isFinal){pending+=' '+words;continue}
        committed=i+1
        if(!words)continue
        const d=draft.current
        if(!write(heard,d,words,lang)){setMessage('the last phrase won’t fit. shorten your draft.');r.stop();break}
        setText(d.body);save()
        requestAnimationFrame(()=>{if(area.current)area.current.scrollTop=area.current.scrollHeight})
      }
      if(committed>before)align(heard,pending)
      setPartial(pending)
    }
    function finish(){
      settle(heard,draft.current,lang)
      ear.current=recognition.current=null
      setText(draft.current.body);save()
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
    setBusy(true);setMessage('');save()
    const {body,keystroke_log,used_voice,voice_log=[],tags=[]}=draft.current
    try{
      const post=await api<{id:string}>('/posts','POST',{body,keystroke_log,used_voice,tags,...(used_voice?{voice_log}:{})})
      done.current=true
      try{localStorage.removeItem(key)}catch{}
      location.replace('/post/'+post.id)
    }catch(e){
      setBusy(false)
      if((e as {status:number}).status===401)signIn({kind:'resume',id:user.id})
      else setMessage((e as Error).message)
    }
  }
  return <>
    <Back/>
    <section className="writer">
      <h1>write something</h1>
      <p>no pasting, just type what happened. you can also dictate, then fix any word the mic got wrong.</p>
      <textarea ref={area} aria-label="your experience" placeholder="what happened?" rows={11}
        readOnly={listening || busy || !ready} lang={lang} autoComplete="off" autoCorrect="on" spellCheck autoCapitalize="sentences"
        value={text} onChange={change} onPaste={reject} onDrop={reject} onDragOver={e=>e.preventDefault()}
        onKeyDown={e=>{if(pasteShortcut(e))reject(e)}}/>
      <div className="row controls">
        <button onClick={mic} aria-pressed={listening} disabled={busy || !ready}><Icon name={listening?'stop':'mic'}/>{listening?'stop':'dictate'}</button>
        <select aria-label="speech language" value={lang} onChange={e=>setLang(e.target.value)} disabled={listening || busy}>
          <option value="en-IN">English (IN)</option><option value="en-US">English (US)</option>
          <option value="te-IN">తెలుగు</option><option value="hi-IN">हिन्दी</option><option value="ta-IN">தமிழ்</option><option value="kn-IN">ಕನ್ನಡ</option>
        </select>
        <small>{count} / 5000</small>
      </div>
      <TagPicker value={tags} disabled={busy || !ready} onChange={next=>{draft.current.tags=next;setTags(next);schedule()}}/>
      {listening && <p aria-live="polite">{partial || 'listening… take your time, pauses are fine.'}</p>}
      <p className="feedback" role="status">{message || (count<80?(80-count)+' more characters to publish':'ready to publish')}</p>
      <div className="row publish">
        <small>{storageError?'local saving unavailable':restored?'draft restored on this device':'draft saves on this device'}</small>
        <button className="primary" disabled={busy || listening || count<80 || count>5000} onClick={publish}>{busy?'publishing…':'publish'}</button>
      </div>
      <p className="fineprint">posts are public. you can edit one for 30 minutes after publishing. we store key categories, timing and the length of spoken pauses for the score. dictation adds text at the end with commas and full stops, and may send audio to your browser’s speech service. Scarr saves no audio. your browser underlines words that may be misspelled.</p>
    </section>
  </>
}
