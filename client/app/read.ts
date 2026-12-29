import {cookies} from 'next/headers'
import {notFound} from 'next/navigation'
import {cache} from 'react'
import type {Profile} from './model'
// Longer than the API may take to reach the database and answer, so a slow computer still gets its page.
export const patience=20000
export async function read<T>(path:string):Promise<T>{
  const session=(await cookies()).get('longhand_session')?.value
  const result=await fetch((process.env.API_ORIGIN||'http://127.0.0.1:4000')+path,{
    cache:'no-store',headers:session?{cookie:'longhand_session='+encodeURIComponent(session)}:{},
    signal:AbortSignal.timeout(patience)
  }).catch(e=>{
    // One plain line in the server window instead of a page of code locations.
    const problem=Error((e as Error).name==='TimeoutError'?'The API took longer than '+patience/1000+' seconds, so one page could not be shown. Reloading it usually helps.':'The API could not be reached.')
    problem.stack=problem.message
    throw problem
  })
  if([400,404].includes(result.status))notFound()
  if(!result.ok)throw Error('could not load posts')
  return result.json()
}
export const viewer=cache(async()=> (await cookies()).has('longhand_session') ?
  (await read<{user:Profile|null}>('/auth/me')).user : null)
