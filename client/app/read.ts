import {cookies} from 'next/headers'
import {notFound} from 'next/navigation'
import {cache} from 'react'
import type {Profile} from './model'
// Longer than the API may take to reach the database and answer, so a slow computer still gets its page.
export const patience=20000
export async function read<T>(path:string):Promise<T>{
  const result=await ask(path,(await cookies()).get('longhand_session')?.value)
  if([400,404].includes(result.status))notFound()
  if(!result.ok)throw Error('could not load posts')
  return result.json()
}
/** What a signed-out visitor would get, whoever is asking. For anything that is not made for one person. */
export async function readPublic<T>(path:string):Promise<T>{
  const result=await ask(path)
  if(!result.ok)throw Error('could not load '+path.split('?')[0])
  return result.json()
}
function ask(path:string,session?:string){
  return fetch((process.env.API_ORIGIN||'http://127.0.0.1:4000')+path,{
    cache:'no-store',headers:session?{cookie:'longhand_session='+encodeURIComponent(session)}:{},
    signal:AbortSignal.timeout(patience)
  }).catch(e=>{
    // One plain line in the server window instead of a page of code locations.
    const problem=Error((e as Error).name==='TimeoutError'?'The API took longer than '+patience/1000+' seconds, so one page could not be shown. Reloading it usually helps.':'The API could not be reached.')
    problem.stack=problem.message
    throw problem
  })
}
/** For something beside the main content. If it fails or takes too long, the page goes on without it. */
export function aside<T,F>(work:Promise<T>,without:F,wait=3000):Promise<T|F>{
  let timer:ReturnType<typeof setTimeout>
  return Promise.race([work.catch(()=>without),new Promise<F>(done=>{timer=setTimeout(done,wait,without)})]).finally(()=>clearTimeout(timer))
}
export const viewer=cache(async()=> (await cookies()).has('longhand_session') ?
  (await read<{user:Profile|null}>('/auth/me')).user : null)
