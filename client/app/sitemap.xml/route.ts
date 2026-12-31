import {readPublic} from '../read'
import {later,sitemapFile,type SitemapFiles} from '../sitemap-file'
import {lastFile} from '../sitemap-limits'
// Made for each request. The API is not running while the site is being built.
export const dynamic='force-dynamic'
/** Lists the other sitemap files. */
export async function GET(){
  try{
    const {files}=await readPublic<SitemapFiles>('/public-pages?kind=files')
    // Never points at a file that this site would not serve.
    if([...files.posts,...files.people].some(n=>n>lastFile))throw Error('There are more sitemap files than '+lastFile+'. The README says what to do.')
    return sitemapFile(['/sitemap-pages.xml',...files.posts.map(n=>'/sitemap-stories-'+n+'.xml'),...files.people.map(n=>'/sitemap-people-'+n+'.xml')],true)
  }catch(e){console.error((e as Error).message);return later()}
}
