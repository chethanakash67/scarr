import {read,viewer} from '../read'
import type {Notices} from '../model'
import {NoticeList,SignInFirst} from './list'
export default async function Page(){
  if(!await viewer())return <SignInFirst/>
  return <NoticeList initial={await read<Notices>('/me/notifications')}/>
}
