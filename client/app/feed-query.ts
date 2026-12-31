import {kindOf} from './kinds'
import {isTag} from './tags'

export type Params=Record<string,string|string[]|undefined>
const asks=['q','in','sort','tag','type']
/** What the front page was asked to show. The page and its description both read it from here. */
export function readQuery(params:Params){
  const one=(name:string)=>typeof params[name]==='string'?params[name]:''
  const value=one('sort'),asked=asks.filter(name=>params[name]!==undefined)
  return {
    sort:value && ['top','for-you','following','latest'].includes(value)?value:'home',
    // Trim to the API's limit without splitting an emoji.
    q:one('q').replaceAll('\0','').trim().slice(0,100).replace(/[\uD800-\uDBFF]$/,'').trim(),
    people:one('in')==='people',tag:isTag(params.tag)?params.tag:'',type:kindOf(params.type)??'',
    // Only the plain front page is listed. A guest sees the same stories under Latest. Anything else it
    // can be asked for is a view of the same stories. What a campaign adds to a link changes nothing.
    plain:!asked.length || (asked.length===1 && params.sort==='latest')
  }
}
