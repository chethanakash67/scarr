'use client'
import {useState} from 'react'
import {api,type Post} from './model'
import {note} from './restore'
import {Glyph} from './profile-art'
import {Modal,useSession} from './shell'

// What writers agree to. If its meaning changes, raise shareTerms in server/src/sharing.ts.
export function SharingTerms({credit}:{credit:string}){
  return <>We may post it, or part of it, on Scarr’s own pages in other apps, such as Instagram or LinkedIn, so more people find it. It will be credited to {credit}. Only you and the Scarr team see this choice, and you can switch it off at any time.</>
}
/** On the writer's own stories: whether Scarr may share this one, and a way to change that. */
export function useSharing(post:Post){
  const {signIn}=useSession()
  const [allowed,setAllowed]=useState(!!post.allows_sharing)
  const [asking,setAsking]=useState(false)
  const [busy,setBusy]=useState(false)
  const [said,setSaid]=useState('')
  const [error,setError]=useState('')
  async function change(allow:boolean){
    setBusy(true);setError('');setSaid('')
    try{
      const r=await api<{allows_sharing:boolean}>('/posts/'+post.id+'/sharing',allow?'POST':'DELETE')
      setAllowed(r.allows_sharing);note(post.id,r);setAsking(false)
      if(!allow)setSaid('Scarr can’t share this story any more. Anything already shared may still be out there.')
    }catch(e){
      if((e as {status?:number}).status===401){setAsking(false);signIn({kind:'login'})}
      else setError((e as Error).message)
    }finally{setBusy(false)}
  }
  const credit=post.is_anonymous?'“Anonymous”, never your name':'you, as @'+post.username
  return {
    item:allowed?{label:'Stop letting Scarr share it',disabled:busy,onSelect:()=>void change(false)}:{label:'Let Scarr share it',onSelect:()=>{setError('');setAsking(true)}},
    line:<>{allowed && <p className="sharingLine"><Glyph name="lock" size={14}/><span>You let Scarr share this story in other apps. Only you and the Scarr team see this.</span>
        <button disabled={busy} onClick={()=>change(false)}>Turn off</button></p>}
      {said && <p role="status" className="sharingLine"><span>{said}</span></p>}
      {error && !asking && <p role="alert">{error}</p>}
      {asking && <Modal title="Let Scarr share this story?" close={()=>{if(!busy)setAsking(false)}}>
        <p><SharingTerms credit={credit}/></p>
        {error && <p role="alert">{error}</p>}
        <div className="row"><button disabled={busy} onClick={()=>setAsking(false)}>Not now</button><button className="primary" disabled={busy} onClick={()=>change(true)}>{busy?'Saving…':'Allow'}</button></div>
      </Modal>}</>
  }
}
