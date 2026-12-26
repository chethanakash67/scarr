export type Options={client_id:string|null,nonce:string|null,email_ready:boolean}
export type GoogleApi={
  initialize:(settings:{client_id:string,nonce:string,callback:(data:{credential:string})=>void})=>void,
  renderButton:(element:HTMLElement,settings:Record<string,string|number>)=>void
}

// GIS owns one configuration per document. React may mount and unmount our
// buttons many times, including during Strict Mode effect checks.
export function createGooglePage(){
  let request:Promise<Options>|undefined
  let initialized=false
  let expiresAt=0
  let active:((token:string)=>void)|undefined
  return {
    options(load:()=>Promise<Options>){
      if(!request){
        expiresAt=Date.now()+600000
        request=load().catch(error=>{request=undefined;throw error})
      }
      return request
    },
    remaining(){return Math.max(0,expiresAt-Date.now())},
    invalidate(){expiresAt=0;active=undefined},
    attach(service:GoogleApi,options:Options,accept:(token:string)=>void){
      const {client_id,nonce}=options
      if(!client_id || !nonce || Date.now()>=expiresAt)throw Error('Google sign-in needs a fresh page')
      if(!initialized){
        service.initialize({client_id,nonce,callback:response=>active?.(response.credential)})
        initialized=true
      }
      active=accept
      return ()=>{if(active===accept)active=undefined}
    }
  }
}

export const googlePage=createGooglePage()
