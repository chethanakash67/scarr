// Keep in step with client/app/tags.ts. tests/tags.test.mjs compares them.
/** The first tag says what a story is about. Each topic lists the details that can go with it. */
export const topics={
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
} as const
export const tags={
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
} as const
export type Tag=keyof typeof tags
export const tagKeys=Object.keys(tags) as [Tag,...Tag[]]
/** A post can have a topic, and one detail that goes with it. */
export function tagsFit(chosen:readonly string[]){
  const topic=chosen.find(tag=>Object.hasOwn(topics,tag))
  const rest=[...new Set(chosen)].filter(tag=>tag!==topic)
  if(!topic)return !rest.length
  return rest.length<2 && rest.every(tag=>(topics[topic as keyof typeof topics] as readonly string[]).includes(tag))
}
/** The topic first. */
export const inOrder=(chosen:readonly Tag[])=>[...new Set(chosen)].sort((a,b)=>Number(Object.hasOwn(topics,b))-Number(Object.hasOwn(topics,a)))
/** Tags whose name starts with the search, so typing "tech" finds Technical posts. */
export function tagsMatching(q:string){
  const text=q.toLowerCase()
  if(text.length<3)return []
  return tagKeys.filter(key=>[tags[key],...tags[key].split(' ')].some(name=>name.toLowerCase().startsWith(text)))
}
