'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {api,type Settings} from './model'
import {Glyph} from './profile-art'

type Challenge={challenge_id:string,purpose:'password'}

export function PasswordSettings({account,onBack,onSaved,onStale}:{
  account:Settings,onBack:()=>void,onSaved:()=>void,onStale:()=>Promise<void>
}){
  const changing=account.password_set
  const [challenge,setChallenge]=useState<Challenge|null>(null)
  const [seconds,setSeconds]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const form=useRef<HTMLFormElement>(null)
  const pending=useRef(false)
  useEffect(()=>{
    const name=challenge?'code':changing?'current_password':'password'
    form.current?.querySelector<HTMLInputElement>('input[name='+name+']')?.focus()
  },[challenge,changing])
  useEffect(()=>{
    if(!seconds)return
    const timer=window.setTimeout(()=>setSeconds(s=>Math.max(0,s-1)),1000)
    return ()=>clearTimeout(timer)
  },[seconds])
  async function submit(resend=false){
    if(pending.current || !form.current)return
    const values=new FormData(form.current)
    const password=String(values.get('password'))
    const confirm=String(values.get('confirm_password'))
    const current=values.get('current_password')
    if(password!==confirm){setError('Passwords do not match.');return}
    if(password===current){setError('Choose a different new password.');return}
    if(new TextEncoder().encode(password).length>72){setError('Use a password that fits in 72 bytes.');return}
    pending.current=true
    setBusy(true);setError('')
    try{
      if(!challenge || resend){
        // The server chooses the signed-in mailbox. Send the new password only with its code.
        const next=await api<Challenge>('/me/password/code','POST',changing?
          {mode:'change',current_password:current}:{mode:'create'})
        setChallenge(next);setSeconds(60)
      }else{
        await api('/auth/verify','POST',{
          purpose:'password',challenge_id:challenge.challenge_id,code:values.get('code'),
          password,confirm_password:confirm
        })
        onSaved()
      }
    }catch(e){
      setError((e as Error).message)
      // A password was created in another tab. Show the form that fits the account now.
      if((e as {status?:number}).status===409)await onStale().catch(()=>{})
    }
    finally{pending.current=false;setBusy(false)}
  }
  function handleSubmit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    void submit()
  }
  return <form ref={form} className="editProfile passwordForm" onSubmit={handleSubmit}>
    <div hidden={!!challenge}>
      <p>{changing?'Enter your current Scarr password to continue.':'Create a Scarr password to sign in with email. You can still use Google.'}</p>
      {changing && <label>Current password
        <input type="password" name="current_password" autoComplete="current-password" minLength={8} maxLength={72} required readOnly={busy || !!challenge}/>
      </label>}
      <label>New password
        <input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={72} required readOnly={busy || !!challenge}/>
        <small>Use at least 8 characters.</small>
      </label>
      <label>Confirm password
        <input type="password" name="confirm_password" autoComplete="new-password" minLength={8} maxLength={72} required readOnly={busy || !!challenge}/>
      </label>
      <p>We’ll send a verification code to <strong>{account.email}</strong>.</p>
    </div>
    {challenge && <>
      <p role="status">Enter the six-digit code sent to <strong>{account.email}</strong>. It expires in 10 minutes.</p>
      <label>Verification code
        <input key={challenge.challenge_id} name="code" type="text" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" maxLength={6} required readOnly={busy}/>
      </label>
    </>}
    <small className="sessionHint"><Glyph name="lock"/>Saving your password signs out other devices.</small>
    {error && <p role="alert">{error}</p>}
    <button className="primary" disabled={busy}>{busy?'Please wait…':challenge?'Verify and save password':'Send verification code'}</button>
    {challenge && <button type="button" disabled={busy || seconds>0} onClick={()=>void submit(true)}>
      {seconds?'Resend in '+seconds+'s':'Resend code'}
    </button>}
    <button type="button" disabled={busy} onClick={onBack}>Back to settings</button>
  </form>
}
