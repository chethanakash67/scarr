import {viewer} from '../read'
import {WritePage} from './writer'
export default async function Page(){
  return <WritePage user={await viewer()}/>
}
