import {cookies} from 'next/headers'
import {notFound} from 'next/navigation'
import {cache} from 'react'
import type {Profile} from './model'
export async function read<T>(path:string):Promise<T>{
  const session=(await cookies()).get('longhand_session')?.value
  const result=await fetch((process.env.API_ORIGIN||'http://127.0.0.1:4000')+path,{
    cache:'no-store',headers:session?{cookie:'longhand_session='+encodeURIComponent(session)}:{},
    signal:AbortSignal.timeout(8000)
  })
  if([400,404].includes(result.status))notFound()
  if(!result.ok)throw Error('could not load posts')
  return result.json()
}
export const viewer=cache(async()=> (await cookies()).has('longhand_session') ?
  (await read<{user:Profile|null}>('/auth/me')).user : null)
