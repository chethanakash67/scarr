import {readPublic} from '../../../read'
import {later,sitemapFile,type PublicPages} from '../../../sitemap-file'
import {fileNumber} from '../../../sitemap-limits'
export const dynamic='force-dynamic'
/** /sitemap-stories-1.xml and /sitemap-people-1.xml. next.config.ts sends those addresses here. */
export async function GET(_request:Request,{params}:{params:Promise<{kind:string,file:string}>}){
  const {kind,file}=await params
  const missing=()=>new Response('Not found.\n',{status:404,headers:{'content-type':'text/plain; charset=utf-8'}})
  const n=fileNumber(file)
  if((kind!=='stories' && kind!=='people') || !n)return missing()
  try{
    const {posts,people}=await readPublic<PublicPages>('/public-pages?file='+n+'&kind='+(kind==='stories'?'posts':'people'))
    const paths=kind==='stories'?posts.map(id=>'/post/'+id):people.map(name=>'/u/'+name)
    // A file that has lost everything in it is gone, and the list no longer names it.
    return paths.length?sitemapFile(paths):missing()
  }catch(e){console.error((e as Error).message);return later()}
}
