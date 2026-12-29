'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {api,feedLabels,type Profile,type Settings} from './model'
import {Cover,Glyph} from './profile-art'
import {Modal} from './shell'
import {TypedField} from './typed-field'
import {PasswordSettings} from './password-settings'
import {PolicyLinks} from './policy-links'
import {BlockedPeople,DownloadData,LeaveScarr} from './safety'

async function cropPhoto(file:File,cover:boolean){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>8*1024*1024)
    throw Error('Choose a JPG, PNG or WebP image under 8 MB.')
  const image=await createImageBitmap(file)
  try{
    const canvas=document.createElement('canvas')
    canvas.width=cover?1440:320
    canvas.height=cover?288:320
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='#fffefa'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    const scale=Math.max(canvas.width/image.width,canvas.height/image.height)
    const w=image.width*scale,h=image.height*scale
    ctx.drawImage(image,(canvas.width-w)/2,(canvas.height-h)/2,w,h)
    return canvas.toDataURL('image/jpeg',.84).split(',')[1]
  }finally{image.close()}
}

type Words=Record<string,string|null>
const names:Record<string,string>={display_name:'Name',headline:'Headline',about:'About',location:'Location',website:'Website',theme:'Cover colour',photo:'Photo',cover:'Cover photo',
  pronouns:'Pronouns',work:'Work',education:'Education',topics:'Topics',languages:'Languages',links:'Links'}
const plain=['display_name','headline','about','location','website'] as const
const same=(a:unknown,b:unknown)=>JSON.stringify(a??'')===JSON.stringify(b??'')
const readable=(key:string,value:unknown)=>key==='photo' || key==='cover'?(value?'a new picture':'removed'):
  Array.isArray(value)?value.map(v=>typeof v==='string'?v:v.label).join(', ')||'empty':String(value||'')||'empty'

export function EditProfile({person:p,close,focus}:{person:Profile,close:()=>void,focus:'intro'|'about'|'links'}){
  useEffect(()=>{
    if(focus==='intro')return
    const field=document.querySelector<HTMLElement>(focus==='about'?'.editWriter textarea':'.editWriter input[name=website]')
    field?.focus({preventScroll:true})
    field?.scrollIntoView({block:'center'})
  },[focus])
  const [name,setName]=useState(p.display_name||'')
  const [theme,setTheme]=useState(p.theme)
  const [cover,setCover]=useState<string|null>()
  const [links,setLinks]=useState(p.writer.links?.length?p.writer.links:focus==='links'?[{label:'',url:''}]:[])
  const coverUrl=cover?'data:image/jpeg;base64,'+cover:cover===undefined && p.cover_version?'/api/covers/'+p.id+'/'+p.cover_version:null
  const [photo,setPhoto]=useState<string|null>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  // What this form started from. Only differences are saved, and the server checks that nobody
  // changed the same thing meanwhile.
  const base=useRef<{words:Words,writer:Record<string,unknown>}>({
    words:{display_name:p.display_name,headline:p.headline,about:p.about,location:p.location,website:p.website,theme:p.theme,photo:p.avatar_version??null,cover:p.cover_version??null} as Words,
    writer:{...p.writer}
  })
  const [newer,setNewer]=useState<[string,unknown][]>([])
  // The page behind this shows the older profile.
  const leave=()=>newer.length?location.reload():close()
  const preview=photo?'data:image/jpeg;base64,'+photo:photo===undefined && p.avatar_version?'/api/avatars/'+p.id+'/'+p.avatar_version:null
  async function select(file:File,banner=false){
    setBusy(true);setError('')
    try{const data=await cropPhoto(file,banner);if(banner)setCover(data);else setPhoto(data)}
    catch{setError('Choose a readable JPG, PNG or WebP image under 8 MB.')}
    finally{setBusy(false)}
  }
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy)return
    setBusy(true);setError('')
    try{
      const values=Object.fromEntries(new FormData(e.currentTarget))
      function entries(key:string,max:number){
        const list=String(values[key]).split(',').map(s=>s.trim()).filter(Boolean)
        if(list.length>max || list.some(s=>s.length>36))throw Error('Add up to '+max+' '+key+' with up to 36 characters each.')
        return list
      }
      const from=base.current,change:Record<string,unknown>={},was:Record<string,unknown>={}
      for(const [key,value] of [...plain.map(key=>[key,String(values[key]).trim()] as const),['theme',theme] as const])
        if(!same(value,from.words[key])){change[key]=value;was[key]=from.words[key]}
      for(const [key,value] of [['photo',photo],['cover',cover]] as const)
        if(value!==undefined && (value || from.words[key])){change[key]=value;was[key]=from.words[key]}
      const writer:Record<string,unknown>={},writerWas:Record<string,unknown>={}
      for(const [key,value] of Object.entries({pronouns:String(values.pronouns).trim(),work:String(values.work).trim(),education:String(values.education).trim(),
        topics:entries('topics',6),languages:entries('languages',5),links:links.filter(item=>item.label.trim()||item.url.trim())})){
        const old=from.writer[key]??(typeof value==='string'?'':[])
        if(!same(value,old)){writer[key]=value;writerWas[key]=old}
      }
      if(Object.keys(writer).length){change.writer=writer;was.writer=writerWas}
      if(!Object.keys(change).length){leave();return}
      const saved=await api<{username:string}>('/me/profile','PATCH',{...change,was})
      location.replace('/u/'+saved.username)
    }catch(e){
      const {code,latest}=e as {code?:string,latest?:Words & {writer?:Record<string,unknown>}}
      if(code==='profile_changed' && latest){
        // Shown first. Saving again after that is the member's own choice.
        const {writer={},...words}=latest
        base.current={words:{...base.current.words,...words},writer:{...base.current.writer,...writer}}
        setNewer(old=>[...old.filter(([key])=>!(key in words) && !(key in writer)),...Object.entries(words),...Object.entries(writer)])
      }
      setBusy(false);setError((e as Error).message)}
  }
  return <Modal title="Edit profile" close={leave}>
    <form className="editProfile editWriter" onSubmit={submit}>
      <Cover theme={theme} url={coverUrl}>
        <span className="portrait" style={preview?{backgroundImage:'url('+preview+')'}:{}}>{!preview && Array.from(name||p.username)[0].toUpperCase()}</span>
      </Cover>
      <div className="photoControls">
        <label><Glyph name="camera"/>Change photo<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
          onChange={e=>{const file=e.target.files?.[0];if(file)void select(file);e.target.value=''}}/></label>
        {preview && <button type="button" disabled={busy} onClick={()=>setPhoto(null)}>Remove photo</button>}
        <label><Glyph name="camera"/>Change cover<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
          onChange={e=>{const file=e.target.files?.[0];if(file)void select(file,true);e.target.value=''}}/></label>
        {coverUrl && <button type="button" disabled={busy} onClick={()=>setCover(null)}>Remove cover</button>}
      </div>
      {!coverUrl && <fieldset><legend>Cover colour</legend>
        {['clay','forest','ocean','plum'].map(color=><button aria-label={color} title={color} key={color}
          aria-pressed={theme===color} type="button" className={'swatch '+color} onClick={()=>setTheme(color)}/>)}
      </fieldset>}
      <h3>Introduction</h3>
      <div className="fieldPair">
      <label>Name<input required maxLength={60} name="display_name" autoComplete="name" value={name}
        onChange={e=>setName(e.target.value)}/><small>Spaces are welcome. Others can use the same name.</small></label>
      <label>Username<input value={p.username} disabled/><small>Your username can’t be changed, so links to your profile keep working.</small></label>
      </div>
      <TypedField label="Headline" name="headline" max={100} initial={p.headline} example="Night-shift nurse who writes about small wins and hard days"/>
      <TypedField label="About" name="about" max={600} rows={4} initial={p.about}
        example="I left a bank job at 29 to open a tea stall. I write about what went wrong first, and what I would do again."/>
      <div className="fieldPair">
      <label>Pronouns<input name="pronouns" maxLength={32} defaultValue={p.writer.pronouns}/><small>Example: she/her</small></label>
      <label>Location<input name="location" maxLength={80} defaultValue={p.location}/><small>Example: Vijayawada, India</small></label>
      </div>
      <h3>Background & interests</h3>
      <div className="fieldPair">
        <div className="typedField"><label>Work<input name="work" aria-describedby="work-example" maxLength={100} defaultValue={p.writer.work}/></label><small id="work-example">Example: Software tester at a startup</small></div>
        <div className="typedField"><label>Education<input name="education" aria-describedby="education-example" maxLength={100} defaultValue={p.writer.education}/></label><small id="education-example">Example: B.Com, Andhra University</small></div>
      </div>
      <label>Topics you write about<input name="topics" defaultValue={p.writer.topics?.join(', ')}/>
        <small>Example: travel, family, first jobs. Up to six, separated by commas.</small></label>
      <label>Languages<input name="languages" defaultValue={p.writer.languages?.join(', ')}/>
        <small>Example: Telugu, English. Up to five, separated by commas.</small></label>
      <h3>Links</h3>
      <label>Website<input name="website" maxLength={300} type="url" placeholder="https://" defaultValue={p.website}/></label>
      {links.map((link,i)=><div className="editLink" key={i}>
        <label>Link title<input required={!!link.url} maxLength={40} value={link.label}
          onChange={e=>setLinks(links.map((item,n)=>n===i?{...item,label:e.target.value}:item))}/></label>
        <label>Address<input type="url" required={!!link.label} maxLength={300} placeholder="https://" value={link.url}
          onChange={e=>setLinks(links.map((item,n)=>n===i?{...item,url:e.target.value}:item))}/></label>
        <button type="button" aria-label={'Remove link '+(i+1)} onClick={()=>setLinks(links.filter((_,n)=>n!==i))}>×</button>
      </div>)}
      {links.length<4 && <button className="addLink" type="button" onClick={()=>setLinks([...links,{label:'',url:''}])}>+ Add a link</button>}
      <div className="saveBar">
        {error && <p role="alert">{error}</p>}
        {!!newer.length && <div className="newerProfile"><p>Saved there:</p><ul>{newer.map(([key,value])=><li key={key} dir="auto"><b>{names[key]??key}:</b> {readable(key,value)}</li>)}</ul>
          <p>Yours isn’t saved yet. Save again to use yours instead, or close this to keep what was saved.</p></div>}
        <button className="primary" disabled={busy}>{busy?'Please wait…':newer.length?'Save mine instead':'Save profile'}</button>
      </div>
    </form>
  </Modal>
}

export function ProfileSettings({close}:{close:()=>void}){
  const [data,setData]=useState<Settings|null>(null)
  const [view,setView]=useState<'main'|'password'|'blocked'|'leave'>('main')
  const passwordOpen=view==='password'
  const setPasswordOpen=(open:boolean)=>setView(open?'password':'main')
  const [message,setMessage]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [dob,setDob]=useState('')
  const load=()=>api<Settings>('/me/settings')
  // What this form started from. Only differences are saved, so it cannot undo a newer choice.
  const first=useRef<Settings>(null)
  useEffect(()=>{
    load().then(s=>{first.current=s;setDob(s.dob??'');setData(s)}).catch(e=>setError(e.message))
  },[])
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    setBusy(true);setError('')
    try{
      const chosen={dob:dob||null,show_birthday:!!dob && form.has('show_birthday'),show_replies:form.has('show_replies'),home_feed:form.get('home_feed'),
        notify_likes:form.has('notify_likes'),notify_comments:form.has('notify_comments'),notify_follows:form.has('notify_follows'),notify_been:form.has('notify_been')}
      const changed=Object.entries(chosen).filter(([key,value])=>value!==first.current![key as keyof Settings])
      if(changed.length)await api('/me/settings','PATCH',Object.fromEntries(changed))
      location.reload()
    }catch(e){setError((e as Error).message);setBusy(false)}
  }
  async function logout(){
    if(!confirm('Sign out on all devices, including this one?'))return
    setBusy(true)
    try{await api('/auth/logout-all','POST');location.replace('/')}
    catch(e){setError((e as Error).message);setBusy(false)}
  }
  const passwordAction=data?.password_set?'Change password':'Create password'
  return <Modal title={{main:'Settings & privacy',password:passwordAction,blocked:'Blocked accounts',leave:'Delete my account'}[view]} close={close}>
    {data && passwordOpen && <PasswordSettings account={data} onBack={()=>setPasswordOpen(false)} onStale={()=>load().then(setData)} onSaved={()=>{
      setData({...data,password_set:true})
      setMessage(data.password_set?'Password changed.':'Password created. You can now sign in with email or Google.')
      setPasswordOpen(false)
    }}/>}
    {view==='blocked' && <BlockedPeople onBack={()=>setView('main')}/>}
    {data && view==='leave' && <LeaveScarr account={data} onBack={()=>setView('main')}/>}
    {!data && !error && <p role="status">Loading settings…</p>}
    {data && <form hidden={view!=='main'} className="editProfile" onSubmit={save}>
      <h3>Account</h3><p>{data.email}</p>
      <small>Sign-in methods · {[data.password_set?'Password':'',data.google_connected?'Google':''].filter(Boolean).join(' and ')}</small>
      <button className="passwordAction" disabled={busy} type="button" onClick={()=>{
        setError('');setMessage('');setPasswordOpen(true)
      }}><Glyph name="lock"/>{passwordAction}</button>
      {message && <p role="status" className="passwordSuccess">{message}</p>}
      <label>Default home feed<select name="home_feed" defaultValue={data.home_feed}>
        {Object.entries(feedLabels).map(([v,label])=><option key={v} value={v}>{label}</option>)}
      </select></label>
      <small>For you gives priority to people you follow and writers who receive appreciations.</small>
      <h3>Notifications</h3>
      <label className="check"><input type="checkbox" name="notify_likes" defaultChecked={data.notify_likes!==false}/>Likes on my posts</label>
      <label className="check"><input type="checkbox" name="notify_comments" defaultChecked={data.notify_comments!==false}/>Comments on my posts and replies to me</label>
      <label className="check"><input type="checkbox" name="notify_been" defaultChecked={data.notify_been!==false}/>“I’ve been there” on my posts, and stories connected to mine</label>
      <label className="check"><input type="checkbox" name="notify_follows" defaultChecked={data.notify_follows!==false}/>New followers</label>
      <small>These appear under the bell. Scarr doesn’t email you about them.</small>
      <h3>Profile visibility</h3>
      <label className="check"><input type="checkbox" name="show_replies" defaultChecked={data.show_replies}/>Show my Replies tab to visitors</label>
      <small>Your comments remain visible on the posts where you wrote them. Saved posts and insights are always private.</small>
      <label>Date of birth (optional)<input type="date" min="1900-01-01" max={new Date().toISOString().slice(0,10)}
        value={dob} onChange={e=>setDob(e.target.value)}/></label>
      <label className="check"><input type="checkbox" name="show_birthday" disabled={!dob} defaultChecked={data.show_birthday}/>Show my birthday on my profile</label>
      <small>Private by default. Only the month and day are shared if you turn this on. Your birth year stays private.</small>
      <p className="muted">Your posts, profile and follow lists are public. Only the number of appreciations you receive is shown.</p>
      <button disabled={busy} className="primary">Save settings</button>
      <button type="button" disabled={busy} onClick={logout}>Sign out of all devices</button>
      <h3>Safety & your data</h3>
      <div className="settingsLinks">
        <button type="button" disabled={busy} onClick={()=>{setError('');setMessage('');setView('blocked')}}>Blocked accounts</button>
        <DownloadData/>
        <button type="button" className="leave" disabled={busy} onClick={()=>{setError('');setMessage('');setView('leave')}}>Delete my account</button>
      </div>
      <PolicyLinks newTab/>
    </form>}
    {error && <p role="alert">{error}</p>}
  </Modal>
}
