import type {Archive} from '../archive'
import {policies} from '../policy-list'
import {policyMode} from '../policy-mode'
import {readPublic} from '../read'
import {later,sitemapFile} from '../sitemap-file'
import {readyTopics} from '../topics-ready'
export const dynamic='force-dynamic'
/** Every listed page that is not a story or a writer. Only first pages: the rest are linked from there. */
export async function GET(){
  try{
    const [{stories},topics]=await Promise.all([readPublic<Archive>('/stories'),readyTopics()])
    return sitemapFile(['/',...(stories.length?['/stories']:[]),'/how-it-works',...(topics.length?['/topics']:[]),...topics.map(slug=>'/topics/'+slug),
      ...(policyMode()==='approved'?policies.map(([path])=>path):[])])
  }catch(e){console.error((e as Error).message);return later()}
}
