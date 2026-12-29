'use client'
import {useId,useState} from 'react'
import {NoFace,nameless} from '../anonymous'
import type {User} from '../model'
import {SharingTerms} from '../sharing'
import {Modal} from '../shell'

/** What the writer decides just before publishing. Both are off until they tick them. */
export function Choices({user,anonymous,sharing,disabled,change}:{
  user:User,anonymous:boolean,sharing:boolean,disabled:boolean,change:(key:'anonymous'|'sharing',on:boolean)=>void
}){
  const [open,setOpen]=useState(false)
  const id=useId()
  return <div className="choices" role="group" aria-label="Before you publish">
    <div className="choice">
      <label><input type="checkbox" checked={anonymous} disabled={disabled} aria-describedby={id+'a'} onChange={e=>change('anonymous',e.target.checked)}/><b>Post anonymously</b></label>
      <button type="button" className="info" aria-label="How posting anonymously works" aria-expanded={open} aria-controls={id} onClick={()=>setOpen(!open)}>i</button>
      <small id={id+'a'}>Your name and profile are hidden from other people. Scarr still knows it’s you, to keep everyone safe.</small>
    </div>
    <div id={id} hidden={!open} className="explained">
      <ul>
        <li><b>Nobody sees your name.</b> The story says “{nameless}”, with no photo and no link to your profile. If you reply on it, your replies say “{nameless} · Author”.</li>
        <li><b>Only you can find it on your profile.</b> It’s under Anonymous, a section nobody else can see.</li>
        <li><b>You can’t change it later.</b> Even if the story does really well, you can’t put your name on it. You can still edit it for 30 minutes, or delete it at any time.</li>
        <li><b>Scarr keeps a private record.</b> For a safety reason, an administrator can look up who wrote it. Each time is written down.</li>
        <li><b>Your words can give you away.</b> Leave out names, places and details that only you would know.</li>
      </ul>
      <button type="button" onClick={()=>setOpen(false)}>Got it</button>
    </div>
    {anonymous && <p className="publishingAs" role="status"><NoFace/><span>Publishing as <b>{nameless}</b><small>This can’t be changed after you publish.</small></span></p>}
    <div className="choice">
      <label><input type="checkbox" checked={sharing} disabled={disabled} aria-describedby={id+'s'} onChange={e=>change('sharing',e.target.checked)}/><b>Let Scarr share this story</b></label>
      <small id={id+'s'}><SharingTerms credit={anonymous?'“'+nameless+'”, never your name':'you, as @'+user.username}/></small>
    </div>
  </div>
}

/** The last step before an anonymous story: the pen crosses out the writer's name. */
export function ConfirmAnonymous({user,opening,close,publish}:{user:User,opening:string,close:()=>void,publish:()=>void}){
  return <Modal title="Publish without your name?" close={close}>
    <div className="unnamed">
      <p className="swap" aria-label={'Your name is replaced by '+nameless}><span aria-hidden="true" dir="auto"><i>{user.display_name||'@'+user.username}</i>
        <svg viewBox="0 0 100 20" preserveAspectRatio="none"><path d="M1 12Q20 5 38 10T70 9t29-2"/></svg></span><b aria-hidden="true">{nameless}</b></p>
      <blockquote><span><NoFace/>{nameless}</span><q dir="auto">{opening}</q></blockquote>
      <p>This is how everyone will see it. Only you will find it on your profile.</p>
      <p><b>You can’t add your name later,</b> not even if this story does really well.</p>
    </div>
    <div className="row"><button onClick={close}>Go back</button><button className="primary" onClick={publish}>Publish anonymously</button></div>
  </Modal>
}
