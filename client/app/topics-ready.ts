import {aside,readPublic} from './read'
import {approved,enough,topicPages,type Count} from './topic-pages'

export async function readyTopics():Promise<string[]>{
  const ok=approved()
  if(!ok.size)return []
  const {topics}=await readPublic<{topics:Record<string,Count>}>('/topics')
  return Object.keys(topicPages).filter(slug=>ok.has(slug) && enough(topics[topicPages[slug].tag]))
}
/** For links beside something else. If this fails the rest of the page still works. */
export const topicLinks=()=>aside(readyTopics(),[] as string[])
