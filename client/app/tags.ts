// Keep in step with server/src/tags.ts. tests/tags.test.mjs compares them.
export const tagGroups={
  'Work & learning':{technical:'Technical',career:'Career',interviews:'Interviews',education:'Education',business:'Business',money:'Money'},
  'People & life':{family:'Family',relationships:'Relationships',friendship:'Friendship','life-lessons':'Life lessons'},
  Wellbeing:{health:'Health','mental-health':'Mental health',sports:'Sports & fitness'},
  'Out & about':{travel:'Travel',food:'Food',creative:'Arts & creativity',funny:'Funny moments',challenges:'Challenges'}
}
export const tagNames:Record<string,string>=Object.assign({},...Object.values(tagGroups))
export const isTag=(value:unknown):value is string=>typeof value==='string' && Object.hasOwn(tagNames,value)
