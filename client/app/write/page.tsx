import {viewer} from '../read'
import {forViewer} from '../for-viewer'
import {WritePage} from './writer'
export default function Page(){return forViewer(content())}
async function content(){
  return <WritePage user={await viewer()}/>
}
