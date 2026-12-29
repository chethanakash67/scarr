import {read,viewer} from '../read'
import type {Notices} from '../model'
import {forViewer} from '../for-viewer'
import {NoticeList,SignInFirst} from './list'
export default function Page(){return forViewer(content())}
async function content(){
  if(!await viewer())return <SignInFirst/>
  return <NoticeList initial={await read<Notices>('/me/notifications')}/>
}
