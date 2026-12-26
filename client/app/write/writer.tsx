'use client'
import {useEffect,useRef,useState} from 'react'
import {api,type User} from '../model'
import {Auth,Back,Icon,useSession} from '../shell'

import {empty,record,edit,dictate,pasted,pasteShortcut,blocked} from './typing'
import {TagPicker} from '../finder'
import {isTag} from '../tags'
type SpeechResult={isFinal:boolean,0:{transcript:string}}
type Recognition={
  lang:string,continuous:boolean,interimResults:boolean,start():void,stop():void,abort():void,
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
  const timer=useRef<number|undefined>(undefined)
  const done=useRef(false)
  // Set when storage refused a save, so this tab holds the only copy.
  const unsaved=useRef(false)
  const [text,setText]=useState('')
  const [ready,setReady]=useState(false)
  const [voice,setVoice]=useState(false)
  const [tag,setTag]=useState('')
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
      if(!draft.current.body && !draft.current.keystroke_log.length && !draft.current.tag)localStorage.removeItem(key)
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
        if(!isTag(draft.current.tag))delete draft.current.tag
        setText(draft.current.body);setVoice(!!draft.current.used_voice);setTag(draft.current.tag??'')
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
      if(blocked.test(e.inputType) && e.cancelable)reject(e)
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
    function hide(){if(!away)save()}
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
    setText(next);setVoice(d.used_voice);schedule()
  }
  function mic(){
    if(recognition.current){recognition.current.stop();return}
    const Speech=engine()
    if(!Speech || !supported){setMessage('voice input needs a supported browser on HTTPS or localhost. typing still works.');return}
    const r=new Speech()
    r.lang=lang;r.continuous=true;r.interimResults=true
    recognition.current=r
    setMessage('');setListening(true)
    let committed=0
    r.onresult=e=>{
      if(recognition.current!==r)return
      let pending=''
      for(let i=committed;i<e.results.length;i++){
        const result=e.results[i]
        const words=result[0].transcript.trim()
        if(!result.isFinal){pending+=' '+words;continue}
        committed=i+1
        if(!words)continue
        const d=draft.current
        if(!dictate(d,words)){setMessage('the last phrase won’t fit. shorten your draft.');r.stop();break}
        setVoice(true);setText(d.body);save()
        requestAnimationFrame(()=>{if(area.current)area.current.scrollTop=area.current.scrollHeight})
      }
      setPartial(pending)
    }
    r.onend=()=>{
      if(recognition.current!==r)return
      recognition.current=null;setListening(false);setPartial('')
    }
    r.onerror=e=>{
      if(recognition.current===r)setMessage(e.error==='not-allowed'?'allow microphone access to dictate.':'couldn’t hear you. check your mic and connection, then try again.')
      r.onend()
    }
    try{r.start()}catch{r.onerror({error:'unavailable'})}
  }
  async function publish(){
    if(busy || listening || count<80 || count>5000)return
    setBusy(true);setMessage('');save()
    const {body,keystroke_log,used_voice,tag=null}=draft.current
    try{
      const post=await api<{id:string}>('/posts','POST',{body,keystroke_log,used_voice,tag})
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
      <p>no pasting, just type what happened. you can also dictate.</p>
      <textarea ref={area} aria-label="your experience" placeholder="what happened?" rows={11}
        readOnly={listening || busy || !ready} autoComplete="off" autoCorrect="off" spellCheck={false} autoCapitalize="sentences"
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
      <label className="kind">Type of experience
        <TagPicker empty="No tag (optional)" value={tag} disabled={busy || !ready} onChange={value=>{
          if(value)draft.current.tag=value;else delete draft.current.tag
          setTag(value);schedule()
        }}/></label>
      {listening && <p aria-live="polite">{partial || 'listening…'}</p>}
      <p className="feedback" role="status">{message || (count<80?(80-count)+' more characters to publish':voice?'this post will be marked voice assisted.':'ready to publish')}</p>
      <div className="row publish">
        <small>{storageError?'local saving unavailable':restored?'draft restored on this device':'draft saves on this device'}</small>
        <button className="primary" disabled={busy || listening || count<80 || count>5000} onClick={publish}>{busy?'publishing…':'publish'}</button>
      </div>
      <p className="fineprint">posts are public and can’t be edited. we store key categories and timing for the score. dictation adds text at the end and may send audio to your browser’s speech service. Scarr saves no audio.</p>
    </section>
  </>
}
