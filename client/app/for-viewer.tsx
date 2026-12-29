import type {ReactNode} from 'react'
import {viewer} from './read'
import {SameMember} from './shell'
/** Moving between pages keeps the header, and with it the member this tab was opened for. The next page is
 * made for whoever is signed in now. If that is somebody else, it is never shown under the old name. */
export async function forViewer(page:Promise<ReactNode>){
  const [me,shown]=await Promise.all([viewer(),page])
  return <SameMember id={me?.id}>{shown}</SameMember>
}
