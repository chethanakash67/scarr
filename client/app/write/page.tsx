import {viewer} from '../read'
import {forViewer} from '../for-viewer'
import {about} from '../site'
import {WritePage} from './writer'
export const metadata=about({title:'Write a story | Scarr',description:'Write or speak about something you lived through.'})
export default function Page(){return forViewer(content())}
async function content(){
  return <WritePage user={await viewer()}/>
}
