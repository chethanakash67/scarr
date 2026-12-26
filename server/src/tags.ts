// Keep in step with client/app/tags.ts. tests/tags.test.mjs compares them.
export const tags={
  technical:'Technical',career:'Career',interviews:'Interviews',education:'Education',business:'Business',money:'Money',
  family:'Family',relationships:'Relationships',friendship:'Friendship','life-lessons':'Life lessons',
  health:'Health','mental-health':'Mental health',sports:'Sports & fitness',
  travel:'Travel',food:'Food',creative:'Arts & creativity',funny:'Funny moments',challenges:'Challenges'
} as const
export type Tag=keyof typeof tags
export const tagKeys=Object.keys(tags) as [Tag,...Tag[]]
/** Tags whose name starts with the search, so typing "tech" finds Technical posts. */
export function tagsMatching(q:string){
  const text=q.toLowerCase()
  if(text.length<3)return []
  return tagKeys.filter(key=>[tags[key],...tags[key].split(' ')].some(name=>name.toLowerCase().startsWith(text)))
}
