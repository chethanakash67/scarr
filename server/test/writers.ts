import type {Stroke} from '../src/scoring.ts'
import type {Heard} from '../src/voice.ts'

/** Made-up writers, the same on every run. Each types or speaks about the same story. */
const story='I got to the station ten minutes early and still missed the train. The board had changed and nobody said a word. I sat on my bag and laughed. An old man offered me half his orange. We talked about his daughter until the next one came. I have never been so glad to be late. '
export function writers(){
  let seed=42
  const random=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648
  // Hands are uneven: mostly quick, sometimes slow, like a skewed bell.
  const human=(usual:number)=>Math.round(usual*Math.exp((random()+random()+random()-1.5)*.9))
  type How={usual:number,sentence?:number,think?:number,fix?:number,even?:boolean,length?:number}
  function type({usual,sentence=0,think=0,fix=0,even=false,length=540}:How){
    const log:Stroke[]=[];let body='',end=false
    for(const ch of (story+story).slice(0,length)){
      let gap=even?usual:human(usual)
      if(end && sentence)gap+=human(sentence)
      else if(ch===' ' && random()<think)gap+=1500+Math.round(random()*3500)
      log.push([gap,'.!?'.includes(ch)?'s':'c']);body+=ch;end='.!?'.includes(ch)
      if(random()<fix){const n=1+Math.floor(random()*5);for(let i=0;i<n;i++)log.push([human(130),'b']);for(let i=0;i<n;i++)log.push([human(usual),'c'])}
    }
    return {body,log,heard:null as Heard[]|null}
  }
  function swipe(length=540){
    const log:Stroke[]=[],body=(story+story).slice(0,length)
    for(const word of body.match(/\S+\s*/g)!){
      const gap=human(650)+(/[.!?]\s*$/.test(word)?0:0)+(random()<.12?1800:0)
      ;[...word].forEach((ch,i)=>log.push([i?0:gap,'.!?'.includes(ch)?'s':'c']))
      if(random()<.06){log.push([700,'b'],[0,'b'],[0,'b'],[0,'c'],[0,'c'],[0,'c'])}
    }
    return {body,log,heard:null as Heard[]|null}
  }
  function speak(flat=false){
    const body=(story+story).slice(0,540).trim(),heard:Heard[]=[]
    for(let left=body.split(' ').length;left>0;){
      const n=Math.min(left,flat?2:1+Math.floor(random()*4));left-=n
      heard.push([flat?700:random()<.16?1200+Math.round(random()*1800):human(330*n),n])
    }
    heard[0][0]=0
    return {body,log:[] as Stroke[],heard}
  }
  const clean=type({usual:150,sentence:500}),junk=type({usual:150,even:true})
  const said=speak(),half=type({usual:160,sentence:450,length:270})
  return {
    'Fluent, no deletions':clean,
    'Normal, with corrections':type({usual:170,sentence:600,fix:.03}),
    'Slow, one finger':type({usual:900,sentence:1500,length:300}),
    'Long pauses to think':type({usual:180,think:.12}),
    'Phone, swiping words':swipe(),
    'Dictated':said,
    'Half typed, half dictated':{body:half.body+said.body.slice(0,270),log:half.log,heard:said.heard!.slice(0,Math.ceil(said.heard!.length/2))},
    'Short story, 90 characters':type({usual:160,sentence:500,length:90}),
    'Short story, swiped':swipe(90),
    'Even pace, no thinking':junk,
    'Even pace, then junk typed and deleted':{...junk,log:[...junk.log,...Array.from({length:80},():Stroke=>[150,'c']),...Array.from({length:80},():Stroke=>[30,'b'])]},
    'Dictated at one even pace':speak(true),
    'Faster than hands can type':type({usual:18,even:true})
  }
}
