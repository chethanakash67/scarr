export type Stroke = [number, 'c'|'s'|'b'|'d'|'n'|'p'|'f'|'g']

/** Pure server-side calculation. Logs contain no key values or wall-clock times.
 * The first key has no preceding key. Real idle intervals are identified before
 * clipping, so an idle gap and a genuine five-second pause remain distinct.
 * `length` is the published text and `spoken` the characters that were dictated.
 */
export function scoreTyping(log: readonly Stroke[], length: number, spoken = 0) {
  const median = (a: number[]) => {
    if (!a.length) return 0
    a.sort((x,y) => x-y)
    return (a[Math.floor((a.length-1)/2)] + a[Math.floor(a.length/2)]) / 2
  }
  const gaps: number[] = [], endings: number[] = []
  let chars = 0, pastes = 0, active = 0
  let lost = false, bursts = 0, clock = 0, previous = '', lastKey = 0
  let sinceKey = 0, inserted = 0, thinking = false
  // Each focus return gets its own window, even when windows overlap.
  const windows: {end:number, start:number}[] = []
  let first = 0
  for (const [raw, type] of log) {
    const gap = Math.min(5000, Math.max(30, raw))
    clock += gap
    sinceKey += raw
    if (type === 'p') { pastes++; continue }
    if (type === 'f') { lost = true; continue }
    if (type === 'g') {
      if (lost) windows.push({end: clock + 3000, start: inserted})
      lost = false
      continue
    }
    if (type === 'c') chars++
    if (type !== 'b' && type !== 'd') inserted++
    while (first < windows.length) {
      const w = windows[first]
      if (clock <= w.end && inserted - w.start <= 40) break
      if (clock <= w.end) bursts++
      first++
    }
    if (previous) {
      const interval = Math.min(clock - lastKey, 5000)
      gaps.push(interval)
      if (previous === 's') endings.push(interval)
      if (interval > 2000) thinking = true
    }
    // Include a nonzero measured first interval, but no artificial startup time.
    if ((previous || sinceKey > 0) && sinceKey <= 5000) active += Math.min(clock - lastKey, 5000)
    lastKey = clock
    sinceKey = 0
    previous = type
  }
  // A dictated-only entry has no evidence of typing. Never invent keystrokes.
  if (!chars) return {score:0, breakdown:{removed:0,rhythm:0,sentences:0,speed:0,session:0}}

  // How much of what was written did not stay. People rephrase, copying does not.
  // Each percent earns four points, up to all forty at ten percent.
  const written = inserted + spoken
  const share = Math.max(0, written - length) / written
  const removed = Math.min(40, share * 400)
  const mean = gaps.reduce((sum,x) => sum+x,0) / (gaps.length || 1)
  const cv = mean ? Math.sqrt(gaps.reduce((s,x)=>s+(x-mean)**2,0)/gaps.length)/mean : 0
  const rhythm = Math.max(0, Math.min(20, (cv-.3)/.3 * 20))
  const ratio = median(endings) / (median(gaps) || 1)
  const sentences = Math.max(0, Math.min(15, (ratio-1)*15))
  const wpm = active ? chars * 12000 / active : Infinity
  const speed = wpm < 15 ? wpm/1.5 : wpm <= 110 ? 10 : Math.max(0, (150-wpm)/40*10)
  const session = Math.max(0, 15 - 5*pastes - (length > 300 && !thinking ? 5 : 0) - 3*bursts)
  const breakdown = {removed, rhythm, sentences, speed, session}
  const total = Object.values(breakdown).reduce((sum,x)=>sum+x,0)
  return {score: Math.min(100, Math.max(0, Math.round(total*100)/100)), breakdown}
}
