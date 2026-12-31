import {read,viewer} from '../read'
import type {Notices} from '../model'
import {forViewer} from '../for-viewer'
import {about} from '../site'
import {NoticeList,SignInFirst} from './list'
export const metadata=about({title:'Notifications | Scarr',description:'What happened with your stories on Scarr.'})
export default function Page(){return forViewer(content())}
async function content(){
  if(!await viewer())return <SignInFirst/>
  return <NoticeList initial={await read<Notices>('/me/notifications')}/>
}
