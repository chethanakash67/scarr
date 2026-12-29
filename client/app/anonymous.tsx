/** Stands in for a photo wherever a story has no name: a face scribbled out with the pen. */
export function NoFace(){
  return <span aria-hidden="true" className="initial noFace"><svg viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 15q9-7 20-3-14 1-21 9 12-6 24-4-14 2-23 9 12-5 21-3-10 2-16 8 8-3 13-1"/></svg></span>
}
export const nameless='Anonymous'
/** How a writer is mentioned in a sentence. */
export const called=(username?:string|null)=>username?'@'+username:nameless
export const storyBy=(username?:string|null)=>username?'@'+username+'’s story':'this anonymous story'
/** On comments by the writer of an anonymous story, who stays anonymous there as well. */
export function StoryAuthor(){
  return <span className="storyAuthor"><NoFace/>{nameless}<em>Author</em></span>
}
