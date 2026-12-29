/** Milliseconds since the previous entry, and what happened: a character, the end of a sentence,
 * backspace, delete, a new line, a refused paste, or leaving and returning to the page. */
export type Stroke = [number, 'c'|'s'|'b'|'d'|'n'|'p'|'f'|'g']
export type Typing = {rhythm:number,thinking:number,revision:number,penalty:number}
export const between = (n:number,low=0,high=1) => Math.max(low,Math.min(high,n))
export function median(list: readonly number[]) {
  if (!list.length) return 0
  const a = [...list].sort((x,y) => x-y)
  return (a[Math.floor((a.length-1)/2)] + a[Math.floor(a.length/2)]) / 2
}
/** How uneven a list of times is, compared with its average. */
export function variation(list: readonly number[]) {
  const mean = list.reduce((sum,x) => sum+x,0) / (list.length || 1)
  return mean ? Math.sqrt(list.reduce((s,x) => s+(x-mean)**2,0) / list.length) / mean : 0
}
/** Combines the parts. Reworking a story can only lift what is missing, never cost a fluent writer anything. */
export const total = (base:number,bonus:number,penalty:number) => {
  const all = 100*base
  return between(Math.round((all+(100-all)*.1*bonus-penalty)*100)/100,0,100)
}

/** Fewer than this many separate typing actions say too little about how something was written. */
export const enough = 50
type Action = {gap:number,add:number,cut:number,end:boolean}

/** Looks only at timing. It never sees which keys were pressed, and gives null when there is too little to go on.
 * Speed does not count, slow or fast, unless it is beyond what hands can do. */
export function scoreTyping(log: readonly Stroke[]): {score:number,breakdown:Typing}|null {
  // A swipe, a suggestion or a composed letter arrives as several entries at the same moment. It is one action.
  const actions: Action[] = []
  let pastes = 0, bursts = 0, waited = 0, away = false
  let back: {time:number,count:number}|null = null
  for (const [raw,type] of log) {
    waited += raw
    if (type === 'p') { pastes++; continue }
    if (type === 'f') { away = true; continue }
    if (type === 'g') { if (away) back = {time:0,count:0}; away = false; waited = 0; continue }
    const cut = type === 'b' || type === 'd', last = actions.at(-1)
    if (last && waited < 8) {
      if (cut) last.cut++
      else last.add++
      last.end ||= type === 's'
      continue
    }
    actions.push({gap:actions.length ? waited : 0,add:cut ? 0 : 1,cut:cut ? 1 : 0,end:type === 's'})
    // Typing resumes at a speed no one reaches right after coming back from another window.
    if (back) {
      back.time += waited
      back.count++
      if (back.time > 3000) back = null
      else if (back.count > 40) { bursts++; back = null }
    }
    waited = 0
  }
  const written = actions.filter(a => a.add)
  if (written.length < enough) return null
  // Reading or a break is not part of the rhythm, so a very long gap counts as five seconds.
  const gaps = actions.slice(1).map(a => between(a.gap,8,5000))
  const usual = median(gaps)
  // People slow down and speed up. Copying at an even pace and scripts do not.
  const rhythm = between((variation(gaps)-.2)/.4)
  // Stopping to think, either after sentences or anywhere else. One of the two is enough.
  const endings = actions.slice(1).flatMap((a,i) => actions[i].end ? [between(a.gap,8,5000)] : [])
  const chars = written.reduce((sum,a) => sum+a.add,0)
  const atEnds = endings.length > 1 ? median(endings)/(usual || 1)-1 : 0
  const anywhere = gaps.filter(g => g > Math.max(1200,usual*4)).length / Math.max(1,chars/150)
  const thinking = between(Math.max(atEnds,anywhere))
  // Each separate place that was reworked counts once, however much was deleted there. Typing
  // filler and deleting it in one go is a single place.
  let places = 0
  actions.forEach((a,i) => { if (a.cut && !a.add && !(actions[i-1]?.cut && !actions[i-1].add) && actions[i+1]) places++ })
  const revision = between(places / Math.max(3,chars/100))
  const active = gaps.reduce((sum,x) => sum+x,0)
  const pace = active ? written.length*12000/active : Infinity
  const penalty = Math.min(15,5*pastes) + Math.min(15,5*bursts) + between((pace-200)/200)*60
  // A sentence or two leaves no room to stop and think. Then only the rhythm counts.
  const brief = endings.length < 2 && written.length < 150
  return {score:total(brief ? Math.max(rhythm,.5*rhythm+.5*thinking) : .5*rhythm+.5*thinking,revision,penalty),breakdown:{rhythm,thinking,revision,penalty}}
}
