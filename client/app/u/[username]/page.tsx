import {read} from '../../read'
import {WriterPage} from '../../writer-page'
import type {Feed} from '../../model'
import {Back} from '../../shell'
export default async function Page({params}:{params:Promise<{username:string}>}){
  const {username}=await params
  const endpoint='/users/'+encodeURIComponent(username)+'?sort=latest'
  return <><Back/><WriterPage key={username} initial={await read<Feed>(endpoint)}/></>
}
