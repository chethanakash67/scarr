/** Questions shown on the empty page. Keep each one short enough for one line on a small phone. */
export const prompts=[
  'When did you surprise yourself?',
  'What did you almost give up on?',
  'Which rejection changed your plans?',
  'When did a stranger make your day?',
  'Who helped you when you felt lost?',
  'Which conversation stayed with you?',
  'What did you build that nobody used?',
  'Which goodbye caught you off guard?',
  'Which small win meant a lot to you?',
  'What went wrong on your first day?'
]
/** Every question once in a random order, never starting with the one just shown. */
export function shuffled(last?:string,list:readonly string[]=prompts,random=Math.random){
  const all=[...list]
  for(let i=all.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[all[i],all[j]]=[all[j],all[i]]}
  if(all.length>1 && all[0]===last)all.push(all.shift()!)
  return all
}
