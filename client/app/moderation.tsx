'use client'
import {useState,type FormEvent,type ReactNode} from 'react'
import {called,storyBy} from './anonymous'
import {api} from './model'
import {Modal} from './shell'

/** Every change an administrator makes to someone else's account or words asks for a reason first. */
export type Decision={title:string,text:ReactNode,action:string,path:string,method:'POST'|'DELETE',data?:object,danger?:boolean}
export function Decide({decision:d,close,done}:{decision:Decision,close:()=>void,done:(answer?:unknown)=>void}){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function send(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(busy)return
    const reason=String(new FormData(e.currentTarget).get('reason')).trim()
    setBusy(true);setError('')
    try{done(await api(d.path,d.method,{...d.data,reason}))}
    catch(e){
      // Another administrator was faster. The list behind this shows what is true now.
      if((e as {code?:string}).code==='already_done'){alert((e as Error).message);done();return}
      setError((e as Error).message);setBusy(false)
    }
  }
  return <Modal title={d.title} close={()=>{if(!busy)close()}}>
    <form className="editProfile" onSubmit={send}>
      <p>{d.text}</p>
      <label>Reason<textarea name="reason" rows={3} required minLength={3} maxLength={500} autoFocus/></label>
      <small>Saved in the moderation history. Only administrators can read it.</small>
      {error && <p role="alert">{error}</p>}
      <div className="row"><button type="button" disabled={busy} onClick={close}>Cancel</button><button className={'primary'+(d.danger?' danger':'')} disabled={busy}>{busy?'Saving…':d.action}</button></div>
    </form>
  </Modal>
}
export const hideStory=(id:string,name:string|null):Decision=>({title:'Hide this story?',action:'Hide story',method:'POST',path:'/admin/posts/'+id+'/hidden',
  text:<>Nobody will be able to see {storyBy(name)}, including {name?'@'+name:'its writer'}. Nothing is deleted, and you can restore it from Admin → Hidden.</>})
export const showStory=(id:string,name:string|null):Decision=>({title:'Restore this story?',action:'Restore story',method:'DELETE',path:'/admin/posts/'+id+'/hidden',
  text:<>{name?'@'+name+'’s story':'This anonymous story'} will be visible to everyone again, with its comments and reactions.</>})
export const looksFine=(id:string,kind:'story'|'account',name:string|null):Decision=>({title:'Nothing wrong here?',action:'Looks fine',method:'POST',path:'/admin/review/'+kind+'/'+id,
  text:<>{kind==='story'?storyBy(name).replace(/^t/,'T'):'@'+name} leaves this list. It comes back if the words or links change.</>})
export const suspendAccount=(id:string,name:string):Decision=>({title:'Suspend @'+name+'?',action:'Suspend account',method:'POST',path:'/admin/users/'+id+'/suspension',danger:true,
  text:'They will be signed out and can’t sign in until you restore them. Their posts stay up.'})
export const restoreAccount=(id:string,name:string):Decision=>({title:'Restore @'+name+'?',action:'Restore account',method:'DELETE',path:'/admin/users/'+id+'/suspension',
  text:'They will be able to sign in again.'})
export const deleteStory=(id:string,name:string|null):Decision=>({title:'Delete this story?',action:'Delete story',method:'DELETE',path:'/posts/'+id,danger:true,
  text:<>This removes {storyBy(name)} for good. If you may want it back, hide it instead.</>})
export const deleteComment=(post:string,id:string,name:string|null):Decision=>({title:'Delete this comment?',action:'Delete comment',method:'DELETE',path:'/posts/'+post+'/comments/'+id,danger:true,
  text:<>This removes the comment by {called(name)} for good.</>})
export const seeWriter=(id:string):Decision=>({title:'See who wrote this?',action:'Show me who wrote it',method:'POST',path:'/admin/stories/'+id+'/writer',
  text:'The writer was promised that administrators look only for a safety reason. Your name, the time and your reason are saved in the history. The writer’s name is not.'})
