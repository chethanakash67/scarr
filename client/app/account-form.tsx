'use client'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import Script from 'next/script'
import {api,type User,type Profile} from './model'
import {Modal} from './shell'
import {PolicyLinks} from './policy-links'
import {googlePage,type GoogleApi,type Options} from './google-signin'

type Step='leaving'|'login'|'name'|'username'|'signup'|'forgot'|'verify'
type Names={display_name:string,username:string}

function NameQuestion({field,names,change,busy}:{
  field:'name'|'username',names:Names,change:(next:Names)=>void,busy:boolean
}){
  return field==='name'?<label>Name
    <input name="display_name" required maxLength={60} autoComplete="name" value={names.display_name} readOnly={busy}
      placeholder="Your name" onChange={e=>change({...names,display_name:e.target.value})}/>
  </label>:<label>Username
    <input name="username" required pattern="[a-zA-Z0-9_]{3,24}" maxLength={24} autoComplete="username"
      placeholder="Choose a unique username" value={names.username} readOnly={busy}
      onChange={e=>change({...names,username:e.target.value.toLowerCase()})}/>
    <small>3–24 letters, numbers or underscores. No spaces. You can’t change it later.</small>
  </label>
}

const validName=(value:string)=>/[^\s\p{Cf}]/u.test(value) && !/\p{Cc}/u.test(value.trim())
type Challenge={purpose:'login'|'signup'|'reset'|'google',challenge_id:string,choose_name?:boolean}
/** The right password for an account that is waiting to be deleted. */
type Leaving={until:string,keep:string}
type Result={leaving:Leaving}|{needs_profile:true}|Challenge|{user:User}|{reset:true}

function GoogleButton({options,accept,busy}:{options:Options|null,accept:(s:string)=>void,busy:boolean}){
  const box=useRef<HTMLDivElement>(null)
  const callback=useRef(accept)
  const [ready,setReady]=useState(false)
  const [failed,setFailed]=useState(false)
  const [expired,setExpired]=useState(false)
  useEffect(()=>{
    if(!options?.client_id)return
    const timer=window.setTimeout(()=>setExpired(true),googlePage.remaining())
    return ()=>window.clearTimeout(timer)
  },[options])
  useEffect(()=>{callback.current=accept},[accept])
  useEffect(()=>{
    if(expired || failed || !ready || !options?.client_id || !options.nonce || !box.current)return
    const service=(window as Window & {google?:{accounts:{id:GoogleApi}}}).google?.accounts.id
    if(!service){setFailed(true);return}
    const target=box.current
    let detach:(()=>void)|undefined
    try{
      detach=googlePage.attach(service,options,token=>callback.current(token))
      service.renderButton(target,{theme:'outline',text:'continue_with',type:'standard',size:'large',shape:'rectangular',
        width:Math.min(400,Math.floor(target.clientWidth))})
    }catch{setFailed(true)}
    return ()=>{detach?.();target.replaceChildren()}
  },[ready,options,expired,failed])
  if(!options)return <div className="googleSlot" aria-label="loading sign-in options"/>
  if(options.client_id && (expired || !googlePage.remaining()))return <button type="button" onClick={()=>location.reload()}>
    Reload page for a new Google sign-in
  </button>
  if(!options.client_id || failed)return <p className="providerNote">{failed?'Google could not load. try email instead.':'Google sign-in needs setup.'}</p>
  return <>
    <Script src="https://accounts.google.com/gsi/client" strategy="afterInteractive" onReady={()=>setReady(true)} onError={()=>setFailed(true)}/>
    <div className="googleSlot" ref={box} inert={busy}/>
    <div className="divider">or use email</div>
  </>
}

export function AccountForm({signup,resume,hint,complete,close,setup}:{
  setup?:Profile,signup:boolean,resume:boolean,hint:string,complete:(u:User)=>Promise<void>,close:()=>void
}){
  const [step,setStep]=useState<Step>(signup?'name':'login')
  const [challenge,setChallenge]=useState<Challenge|null>(null)
  const [options,setOptions]=useState<Options|null>(null)
  const [email,setEmail]=useState('')
  const credentialRef=useRef('')
  const [names,setNames]=useState<Names>({display_name:setup?.display_name??'',username:''})
  const [code,setCode]=useState('')
  const [leaving,setLeaving]=useState<Leaving|null>(null)
  const [googleSignup,setGoogleSignup]=useState(false)
  const [error,setError]=useState('')
  // What to offer beside an error: a new password, or a new account.
  const [offer,setOffer]=useState<'password'|'signup'|null>(null)
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const [seconds,setSeconds]=useState(0)
  const [opening,setOpening]=useState(false)
  const form=useRef<HTMLFormElement>(null)
  const prev=useRef(step)
  const registration=useRef<Record<string,FormDataEntryValue>>({})
  const retry=useRef<User|null>(null)
  const checking=useRef(false)
  useEffect(()=>{
    if(setup)return
    let live=true
    googlePage.options(()=>api<Options>('/auth/options')).then(r=>{if(live)setOptions(r)}).catch(()=>{if(live)setError('could not load sign-in options')})
    return ()=>{live=false}
  },[setup])
  useEffect(()=>{
    if(!opening)return
    // Back can bring this page back as it was left. Load it as the signed-in member.
    const restored=(e:PageTransitionEvent)=>{if(e.persisted)location.reload()}
    window.addEventListener('pageshow',restored)
    return ()=>window.removeEventListener('pageshow',restored)
  },[opening])
  useEffect(()=>{
    if(prev.current!==step)form.current?.querySelector('input')?.focus()
    prev.current=step
  },[step])
  useEffect(()=>{
    if(!seconds)return
    const t=window.setTimeout(()=>setSeconds(s=>Math.max(0,s-1)),1000)
    return ()=>clearTimeout(t)
  },[seconds])
  function go(next:Step){
    if(busy)return
    registration.current={}
    credentialRef.current=''
    setGoogleSignup(false);setCode('')
    setChallenge(null);setStep(next);setError('');setOffer(null);setNotice('')
  }
  async function run(action:()=>Promise<Result>){
    if(checking.current)return
    checking.current=true
    setBusy(true);setError('');setOffer(null);setNotice('')
    let going=false
    try{
      const result=await action()
      if('leaving' in result){
        setChallenge(null);setLeaving(result.leaving);setStep('leaving')
      }else if('needs_profile' in result){
        setGoogleSignup(true);setStep('name')
      }else if('user' in result){
        registration.current={}
        // Offer "try again" only when finishing really failed. Otherwise the page is
        // already reloading, and the form must stay busy until it goes.
        try{await complete(result.user)}
        catch(e){if(!resume)retry.current=result.user;throw e}
        going=true;setOpening(true)
      }else if('reset' in result){
        setStep('login');setChallenge(null)
        setNotice('password updated. sign in with your new password.')
      }else{
        setChallenge(result);setCode('');setSeconds(60)
        if(result.choose_name && !names.username){setGoogleSignup(true);setStep('name')}
        else setStep('verify')
      }
    }catch(e){
      setError((e as Error).message)
      const code=(e as {code?:string}).code
      setOffer(code==='wrong_password'||code==='account_exists'?'password':code==='no_account' && !resume?'signup':null)
      if((e as {status?:number}).status===409 && (e as Error).message.includes('username is taken')){
        setStep('username')
      }
      if(code==='account_exists'){
        setChallenge(null);setStep('login')
      }
    }finally{if(!going){setBusy(false);checking.current=false}}
  }
  function signInWithGoogle(credential:string,details?:Record<string,FormDataEntryValue>){
    if(busy)return
    void run(async()=>{
      try{
        const result=await api<Result>('/auth/google','POST',{credential,...details})
        if('needs_profile' in result)credentialRef.current=credential
        else{credentialRef.current='';googlePage.invalidate()}
        return result
      }catch(e){
        if((e as {status?:number}).status===401)googlePage.invalidate()
        throw e
      }
    })
  }
  function send(mode:'signup'|'forgot'){
    return run(()=>api<Result>('/auth/'+mode,'POST',{email:email.trim(),...(mode==='signup'?{...registration.current,...names}:{})}))
  }
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    if(retry.current){void run(async()=>({user:retry.current!}));return}
    if(step==='leaving'){void run(()=>api<Result>('/auth/keep','POST',{keep:leaving!.keep}));return}
    const values=Object.fromEntries(new FormData(e.currentTarget))
    if(step==='name'){
      if(!validName(names.display_name)){setError('Enter your name.');return}
      setNames({...names,display_name:names.display_name.trim()})
      setError('');setStep('username');return
    }
    if(step==='username'){
      setError('')
      if(setup){
        void run(async()=>{
          await api('/me/profile','PATCH',names)
          return {user:{id:setup.id,...names}}
        })
      }else if(challenge)setStep('verify')
      else if(googleSignup)signInWithGoogle(credentialRef.current,names)
      else setStep('signup')
      return
    }
    if(step==='login'){void run(()=>api<Result>('/auth/login','POST',values));return}
    if(step==='forgot'){void send(step);return}
    if(values.password!==values.confirm_password){setError('passwords do not match');return}
    if(step==='signup'){
      registration.current={password:values.password,confirm_password:values.confirm_password}
      void run(()=>api<Result>('/auth/signup','POST',{...values,...names}))
      return
    }
    void run(()=>api<Result>('/auth/verify','POST',{...challenge,...(creating?registration.current:{}),...(creating||challenge?.choose_name?names:{}),...values}))
  }
  const main=step==='login'||(step==='name' && !googleSignup && !setup)
  const picking=step==='name'||step==='username'
  const back=step==='username'?'name':step==='signup'?'username':null
  const reset=challenge?.purpose==='reset'
  const creating=challenge?.purpose==='signup'
  const title=step==='leaving'?'Do you want to stay?':step==='name'?'What’s your name?':step==='username'?'Choose a username':step==='login'?'sign in':step==='signup'?'create an account':step==='forgot'?'change your password':
    reset?'reset password':'check your email'
  const button=step==='leaving'?'Keep my account':step==='name'?'Continue':step==='username'?(setup?'Finish':googleSignup && !challenge?'Email me a code':'Continue'):step==='login'?'sign in':step!=='verify'?'email me a code':reset?'reset password':creating?'verify and sign up':'verify and continue'
  const unavailable=options && !options.email_ready && (step==='forgot'||step==='signup')
  // People leave to fetch the code. A stray click must not discard the form.
  return <Modal title={title} keepOpen={step==='verify'} close={setup?undefined:()=>{if(!busy)retry.current?location.reload():close()}}>
    <div className="accountForm">
      {hint && main && <p className="muted">{hint}</p>}
      {main && !retry.current && <GoogleButton busy={busy} options={options} accept={signInWithGoogle}/>}
      {opening?<p role="status">You’re signed in. Opening Scarr…</p>:main && busy && <p role="status">Checking your account...</p>}
      {error && <div className="problem"><p role="alert">{error}</p>
        {offer && <button type="button" disabled={busy} onClick={()=>go(offer==='password'?'forgot':'name')}>{offer==='password'?'Change password':'Sign up'}</button>}</div>}
      {step==='forgot' && <p>Enter your account email. We’ll send a six-digit code so you can choose a new password. This also adds one if you signed up with Google.</p>}

      {step==='leaving' && <><p>You asked us to delete your account. It will be gone on <b>{new Date(leaving!.until).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})}</b>, with everything you wrote.</p>
        <p>If you keep it, your profile, stories and comments come back as they were.</p></>}
      {step==='verify' && <p className="codeInfo">{challenge?.purpose!=='google'?'Enter the six-digit code sent to ':'Enter the six-digit code sent to the email on your Google account'}
        {challenge?.purpose!=='google' && <strong>{email}</strong>}. The code expires in 10 minutes.</p>}
      {step==='signup' && <p>We’ll email you a six-digit code to confirm this address and finish creating your account.</p>}
      {unavailable && <p role="alert">email delivery needs setup before we can send you a code.</p>}
      {notice && <p role="status">{notice}</p>}
      <form key={step} ref={form} onSubmit={submit}>
        {!retry.current && <>
          {!picking && step!=='verify' && step!=='leaving' && <label>email<input name="email" type="email" value={email} onChange={e=>setEmail(e.target.value)}
            autoComplete="email" maxLength={254} required readOnly={busy}/></label>}
          {step==='login' && <>
            <label>password<input type="password" name="password" minLength={8} maxLength={72} autoComplete="current-password" required readOnly={busy}/></label>
            <button className="forgot" type="button" disabled={busy} onClick={()=>go('forgot')}>forgot password?</button>
          </>}
          {step==='verify' && <>
            <label>verification code<input key={challenge?.challenge_id} className="code" name="code" type="text" inputMode="numeric"
              value={code} onChange={e=>setCode(e.target.value)} pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required readOnly={busy}/></label>
          </>}
          {picking && <NameQuestion field={step} names={names} change={setNames} busy={busy}/>}
          {(reset||step==='signup') && <>
              <label>new password<input type="password" name="password" autoComplete="new-password" minLength={8} maxLength={72}
                placeholder="at least 8 characters" required readOnly={busy}/></label>
              <label>confirm password<input type="password" name="confirm_password" minLength={8} maxLength={72} autoComplete="new-password" required readOnly={busy}/></label>
          </>}
        </>}
        <button type="submit" className="primary" disabled={busy || !!unavailable}>{opening?'opening Scarr…':busy?'please wait…':retry.current?'try again':button}</button>
        {step==='verify' && (reset||creating) && <button type="button" className="switch" disabled={busy || seconds>0}
          onClick={()=>send(reset?'forgot':'signup')}>{seconds?'resend in '+seconds+'s':'send another code'}</button>}
        {step==='verify' && !reset && !creating && <p>Need a new code? {seconds?'Sign in again in '+seconds+'s.':'Sign in again to request one.'}</p>}
        {!retry.current && back && <button type="button" disabled={busy} className="switch"
          onClick={()=>{setError('');setStep(back)}}>Back</button>}
        {step==='leaving' && !retry.current?<button type="button" disabled={busy} className="switch" onClick={close}>Leave it to be deleted</button>:setup?<button type="button" disabled={busy} className="switch" onClick={close}>Sign out</button>:
          !retry.current && !back && !(resume && step==='login') && <button type="button" disabled={busy} className="switch"
            onClick={()=>go(step==='login'?'name':'login')}>{step==='login'?'new here? sign up':main?'already a member? sign in':'back to sign in'}</button>}
      </form>
      {(step==='signup' || main) && !retry.current && <PolicyLinks newTab/>}
    </div>
  </Modal>
}
