import {read} from '../../read'
import {Story} from '../../timeline'
import type {Post} from '../../model'
import {Back} from '../../shell'
export default async function Page({params}:{params:Promise<{id:string}>}){
  const {id}=await params
  const post=await read<Post>('/posts/'+encodeURIComponent(id))
  return <><Back/><Story post={post} single/></>
}
