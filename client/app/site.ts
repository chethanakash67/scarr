import type {Metadata} from 'next'
/** The public address of this site, from the server's settings. */
export const site=()=>new URL(process.env.CLIENT_ORIGIN||'http://localhost:3000').origin
export const address=(path:string)=>site()+path

// One picture for everything without its own. It shows no story, no name and no face.
const picture={url:'/share.png',width:1200,height:630,type:'image/png',alt:'Scarr. Every scar has a story.'}
type About={title:string,description:string,
  /** The one address of this page. Left out for pages that are only of use to the person on them. */
  path?:string,
  /** Search engines are told not to list a page without an address, or with this off. */
  listed?:boolean,
  /** What a shared link shows, when that is not the title of the page. */
  shared?:string,kind?:'website'|'article'|'profile',author?:string,
  /** This route draws its own picture. */
  ownPicture?:boolean}
/** What browsers, search engines and share previews are told about a page. Next replaces these objects
 * as a whole, so every page gets all of them from here. */
export function about({title,description,path,listed=!!path,shared=title,kind='website',author,ownPicture}:About):Metadata{
  const pictures=ownPicture?{}:{images:[picture]}
  return {title,description,...(path && listed?{alternates:{canonical:path}}:{}),
    // Always said outright. A page that said nothing would take over whatever the layout says.
    robots:listed?{index:true,follow:true,'max-image-preview':'large'}:{index:false},
    openGraph:{title:shared,description,siteName:'Scarr',type:kind,...(path?{url:path}:{}),...(author?{authors:[author]}:{}),...pictures} as Metadata['openGraph'],
    twitter:{card:'summary_large_image',title:shared,description,...pictures}}
}
