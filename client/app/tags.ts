// Keep in step with server/src/tags.ts. tests/tags.test.mjs compares them.
/** The first tag says what a story is about. Each topic lists the details that can go with it. */
export const topics:Record<string,readonly string[]>={
  technical:['interviews','projects','problem-solving','learning','challenges','achievements'],
  career:['interviews','first-job','job-change','workplace','challenges','achievements'],
  education:['exams','college-life','teachers','projects','learning','challenges'],
  money:['strategy','saving','investing','debt','mistakes','life-lessons'],
  business:['strategy','starting-up','customers','mistakes','challenges','achievements'],
  relationships:['friendship','love','marriage','breakup','trust','life-lessons'],
  family:['childhood','parenting','celebrations','loss','life-lessons','funny'],
  health:['mental-health','recovery','hospital','habits','challenges','life-lessons'],
  travel:['solo-trip','people-met','adventure','culture','mistakes','funny'],
  food:['cooking','memories','street-food','culture','mistakes','funny'],
  sports:['training','competition','teamwork','recovery','challenges','achievements'],
  creative:['writing','music','art','on-stage','projects','learning'],
  everyday:['kindness','memories','new-beginnings','challenges','life-lessons','funny']
}
export const tagNames:Record<string,string>={
  technical:'Technical',career:'Career',education:'Education',money:'Financial',business:'Business',
  relationships:'Relationships',family:'Family',health:'Health',travel:'Travel',food:'Food',
  sports:'Sports & fitness',creative:'Arts & creativity',everyday:'Everyday life',
  interviews:'Interview',projects:'Project','problem-solving':'Problem solving',learning:'Learning',
  challenges:'Challenge',achievements:'Achievement','first-job':'First job','job-change':'Job change',workplace:'Workplace',
  exams:'Exam','college-life':'College life',teachers:'Teacher',strategy:'Strategy',saving:'Saving',investing:'Investing',
  debt:'Debt',mistakes:'Mistake','life-lessons':'Life lesson','starting-up':'Starting up',customers:'Customer',
  friendship:'Friendship',love:'Love',marriage:'Marriage',breakup:'Breakup',trust:'Trust',
  childhood:'Childhood',parenting:'Parenting',celebrations:'Celebration',loss:'Loss',funny:'Funny moment',
  'mental-health':'Mental health',recovery:'Recovery',hospital:'Hospital',habits:'Habits',
  'solo-trip':'Solo trip','people-met':'People I met',adventure:'Adventure',culture:'Culture',
  cooking:'Cooking',memories:'Memory','street-food':'Street food',training:'Training',competition:'Competition',teamwork:'Teamwork',
  writing:'Writing',music:'Music',art:'Art & design','on-stage':'On stage',kindness:'Kindness','new-beginnings':'New beginning'
}
export const isTag=(value:unknown):value is string=>typeof value==='string' && Object.hasOwn(tagNames,value)
export const isTopic=(tag:string)=>Object.hasOwn(topics,tag)
/** Keeps the first topic and the first detail that goes with it. Older drafts can hold other mixes. */
export function cleanTags(value:unknown){
  const known=(Array.isArray(value)?value:[value]).filter(isTag),topic=known.find(isTopic)
  if(!topic)return []
  const detail=known.find(tag=>topics[topic].includes(tag))
  return detail?[topic,detail]:[topic]
}
