// Random tabs and devices sharing one draft, checked against what was really clicked and heard.
// Nothing here reads how the draft stores a choice, only whether the box is ticked.
import {SharedDraft,chosen} from '../client/app/write/shared-draft.ts'
import {RemoteDraft} from '../client/app/write/remote-draft.ts'
import {cleanTags} from '../client/app/tags.ts'
import {edit} from '../client/app/write/typing.ts'

// With nothing typed, the choices are all there is.
const typed=d=>Object.keys(d.clock??{}).length>0
const fields=d=>typed(d)?['type','related']:['type','related','anonymous','sharing']
const covers=(e,d)=>(typed(d) || e.did===d.did) && (e.all || (!d.others?.length && !e.aside?.length)) && Object.entries(d.clock??{}).every(([k,n])=>(e.clock[k]??0)>=n)
  && Object.entries(d.tagged??{}).every(([t,[,at]])=>(e.tagged?.[t]?.[1]??-1)>=at) && fields(d).every(k=>(e.picked?.[k]?.[1]??-1)>=(d.picked?.[k]?.[1]??-1))
const copy=x=>x===undefined?x:JSON.parse(JSON.stringify(x))
const turn=()=>new Promise(r=>setImmediate(r))

/** Each run depends only on the seed and its number, so `trace` can repeat a single one. */
export async function model(runs,start,{trace=-1,guard=true,discards=true}={}){
  let seed=start
  const random=n=>{seed=Math.imul(seed^seed>>>15,2246822519)+0x6d2b79f5|0;return ((seed^seed>>>13)>>>0)%n}
  const found={runs,ticks:0,unticks:0,merges:0,swaps:0,restarts:0,posts:0,anonymous:0,thrown:0,refused:0,lostAnswers:0,
    // The most that open tabs told each other before all agreed.
    messages:0,
    // What must never happen.
    named:0,flipped:0,publishedNamed:0,lostWords:0,twice:0,differ:0,stuck:0,returned:0,asideNamed:0,forged:0,blocked:0},first={}
  for(let run=Math.max(0,trace);run<(trace<0?runs:trace+1);run++){
    seed=Math.imul(start^run,2654435761)^Math.imul(run+1,1597334677)|0
    let clock=1e9,n=0,messages=0
    const srv={revision:0,draft:null,knows:new Set(),ended:[],posts:[],notices:new Set(),stories:{},noted:new Set(),due:new Set()},over=new Set(),used=new Set(),thrown=new Set(),unheard=[],ticks=[],unticks=[],words=[],log=[],net=[],heard=new Map()
    const note=(kind,x)=>{found[kind]++;first[kind]??={run,x,log:[...log]}}
    /** A text must be anonymous if a tick made on it, or on what it grew from, was not taken back there
     * by someone who had heard of that tick. Words that are public under a name already are past that. */
    const owed=(text,among=ticks)=>!srv.posts.some(p=>!p.anonymous && p.body.includes(text)) && among.find(t=>t.text && text.startsWith(t.text) && !unticks.some(u=>u.text && text.startsWith(u.text) && u.knew.has(t)))
    const learn=(who,from)=>{for(const t of from??[])who.knows.add(t)}
    const devices=Array.from({length:1+random(3)},()=>({disk:new Map(),tabs:[],offline:false,skew:(random(3)-1)*random(7200000)}))
    if(devices.length===1)devices[0].many=true
    const body=t=>t.shared.draft.body,hidden=t=>chosen(t.shared.draft,'anonymous')==='yes'
    const inside=d=>d?[d,...d.others??[]].map(v=>v.did):[]
    const state=dids=>copy({revision:srv.revision,draft:srv.draft,ended:[...srv.ended,...[...new Set([...dids,...inside(srv.draft)])].filter(did=>srv.stories[did]).map(did=>({id:'ticks',did,clock:{},tagged:{},picked:{},at:0,ticks:srv.stories[did]}))]})
    /** What every device is told together with the draft. */
    const root=text=>text.slice(0,text.indexOf('>')+1),texts=d=>d?[d,...d.others??[]].map(v=>v.body):[]
    const told=(held=[])=>{
      // What the server remembers of each story goes to pages that hold it or receive it now.
      const roots=new Set([...held,...texts(srv.draft)].map(root))
      return new Set([...srv.draft?srv.knows:[],...ticks.filter(t=>t.story),...srv.notices,...[...srv.noted].filter(x=>roots.has(root(x.text)))])
    }
    /** The notice that a draft has ended carries every tick its page knew for that story. */
    const notice=(knows,text)=>{for(const x of knows)if(x.text && root(x.text)===root(text))srv.notices.add(x)}
    const answer=(d,ok,fail,make)=>{net.push({d,go(){try{ok(make())}catch(e){fail(e)}},drop(){fail(Object.assign(Error('no answer')))}})}
    function open(d){
      const t={d,view:new Map(d.disk),inbox:[],own:new Map(),knows:new Set(),live:true}
      const put=(k,v)=>{
        v===null?t.view.delete(k):t.view.set(k,v);v===null?d.disk.delete(k):d.disk.set(k,v)
        // What the server was told repeats an older text word for word. It is news to nobody.
        if(v!==null && k!==t.shared?.told)heard.set(v,new Set([...heard.get(v)??[],...t.knows]))
        for(const o of d.tabs)if(o!==t && o.live)o.inbox.push({k,v})
        t.own.set(k,t.inbox.filter(m=>m.k===k).length)
      }
      const read=k=>{const v=t.view.get(k)??null;if(k!==t.shared?.told)learn(t,heard.get(v));return v}
      t.shared=new SharedDraft('ann',()=>({getItem:read,setItem:put,removeItem:k=>put(k,null)}),cleanTags,()=>clock+d.skew)
      t.hear=()=>{
        const m=t.inbox.shift();if(!m)return false
        messages++
        const newer=t.own.get(m.k)??0
        if(newer)t.own.set(m.k,newer-1);else m.v===null?t.view.delete(m.k):t.view.set(m.k,m.v)
        if(m.k!==t.shared.told)learn(t,heard.get(m.v))
        if(m.k===t.shared.ticks)t.shared.learn?.(m.v,!!t.sending)
        else if(!t.sending)m.k===t.shared.key?t.shared.receive(m.v):m.k===t.shared.done && t.shared.sync()
        return true
      }
      t.remote=new RemoteDraft(t.shared,(path,method='GET',data)=>new Promise((ok,fail)=>{
        if(d.offline){fail(Object.assign(Error('offline'),{status:503}));return}
        // The server acts at once. Its answer may take long or never come.
        const mine=new Set(t.knows),held=texts(t.shared.draft)
        let result,error,with_=null
        const refuse=()=>{with_=told(held);error=Object.assign(Error('changed'),{status:409,code:'draft_changed',latest:state(inside(data.draft))})}
        if(path==='/me/draft/ticks'){
          for(const [did,t] of Object.entries(copy(data.stories))){const s=srv.stories[did]??={};for(const [k,n] of Object.entries(t))s[k]=Math.max(s[k]??0,n)}
          for(const x of mine)if(x.text)srv.noted.add(x)
        }else if(path==='/me/draft/discard'){
          // The server hears of it only now.
          for(const [end,knows,text] of unheard)if(end===data.id+data.at)notice(knows,text)
          srv.ended.push(copy(data));srv.revision++;if(srv.draft && covers(data,srv.draft))srv.draft=null}
        else if(method==='GET'){result=state(new URLSearchParams(path.split('?')[1]).getAll('did'));with_=told(held)}
        else if(data.draft && srv.ended.some(e=>covers(e,data.draft)))refuse()
        else if(data.base!==srv.revision)refuse()
        else{
          // Once a page has saved, the server has to know every tick that page knew, however it is told.
          for(const x of mine)if(x.text)srv.due.add(x)
          srv.draft=copy(data.draft);srv.knows=mine;result={revision:++srv.revision}}
        answer(d,ok,fail,()=>{if(t.live)learn(t,with_);if(error)throw error;return result})
      }),()=>{},()=>{},2e9)
      t.shared.sync();d.tabs.push(t);void t.remote.sync()
      return t
    }
    for(const d of devices)for(let i=0;i<(d.many?3+random(2):1+random(3));i++)open(d)
    const deliver=async(lose=0)=>{const m=net.splice(random(net.length),1)[0];if(lose && !random(lose)){found.lostAnswers++;m.drop()}else m.go();await turn()}
    /** The server's own check before it puts a name on a story. */
    const refuses=sent=>[...srv.draft?[srv.draft,...srv.draft.others??[]]:[],...srv.ended,...Object.entries(srv.stories).map(([did,ticks])=>({did,ticks}))].some(v=>v.did===sent.did && Object.entries(v.ticks??{}).some(([k,n])=>n>(sent.undone?.[k]??0)))
    /** A story as the server handles it. The answer comes later, or never. */
    function publish(t,separate){
      t.shared.save();if(!body(t))return
      const sent=t.shared.sending(),anonymous=hidden(t),after=t.shared.before(),knew=new Set([...t.knows,...told(),...srv.noted,...srv.due])
      t.sending=true;t.remote.hold()
      const end=copy({...sent,at:clock+t.d.skew}),since=srv.posts.findIndex(p=>p.id===after && p.did===sent.did)
      let code=null,same=false
      const earlier=srv.posts.filter((p,i)=>p.id===sent.id || (!separate && p.did===sent.did && i>since)),one=earlier.find(p=>p.id===sent.id)??earlier.at(-1)
      if(one){same=one.body===sent.body;code=one.anonymous!==anonymous?'published_as':one.id!==sent.id?'draft_published':null}
      else if(guard && !anonymous && refuses(sent)){code='draft_changed';found.refused++}
      else{
        if(srv.posts.some(p=>p.body===sent.body))note('twice',sent.body)
        if(!anonymous && owed(sent.body,[...knew])){if(run===trace)log.push('server '+JSON.stringify([sent,srv.draft,srv.ended]));note('publishedNamed',sent.body)}
        srv.posts.push({id:sent.id,did:sent.did,body:sent.body,anonymous});found.posts++
        if(anonymous){found.anonymous++;const tick={text:sent.body,story:true};ticks.push(tick)}
      }
      if(!code || same){notice(t.knows,sent.body);over.add(end.did);for(const x of t.knows)used.add(x);srv.ended.push(end);srv.revision++;if(srv.draft && covers(end,srv.draft))srv.draft=null}
      answer(t.d,()=>{
        if(!t.live)return
        if(!code || same){for(const x of ticks)if(x.story && x.text===sent.body)t.knows.add(x)
          t.shared.published(sent);t.live=false;t.remote.close();t.d.tabs.splice(t.d.tabs.indexOf(t),1);open(t.d);return}
        t.sending=false;t.shared.sync();t.remote.release();if(code==='draft_changed')t.remote.refresh();t.again=code==='draft_published'
      },()=>{if(t.live){t.sending=false;t.shared.sync();t.remote.release()}},()=>null)
    }
    for(let i=0,steps=18+random(34);i<steps;i++){
      clock+=random(400)
      const d=devices[random(devices.length)],t=d.tabs[random(d.tabs.length)],was=d.tabs.map(x=>[x,body(x),hidden(x),x.shared.draft.did]),before=unticks.length
      let did=''
      switch(random(discards?17:16)){
        case 0:case 1:case 2:if(!t.sending){const w='<'+n+++'>';t.shared.touch();edit(t.shared.draft,body(t)+w,'insertText');words.push(w);did='types'}break
        case 3:case 4:if(!t.sending){t.shared.save();did='saves'}break
        case 5:case 6:case 7:did='hears';t.hear();break
        case 8:case 9:if(!t.sending){
          const on=!hidden(t),known=new Set(t.knows)
          // Known before it is written, so whatever is written holds it.
          if(on){const tick={text:body(t)};ticks.push(tick);t.knows.add(tick);found.ticks++}
          t.shared.pick('anonymous',on?'yes':null);if(random(4))t.shared.save()
          if(!on){unticks.push({text:body(t),knew:known});found.unticks++}
          did=on?'TICKS':'UNTICKS'}break
        case 10:if(!t.sending && t.shared.draft.others?.length){t.shared.choose(random(t.shared.draft.others.length));if(random(2))t.shared.save();found.swaps++;did='swaps'}break
        case 11:case 12:did='syncs';if(random(2))t.remote.refresh();else void t.remote.sync();await turn();break
        case 13:did=d.offline?'online':'offline';d.offline=!d.offline;break
        case 14:if(!t.sending && !d.offline && !random(2)){publish(t,!!t.again && !random(2));did='publishes';await turn()}
          // Messages already on their way are heard before a person can close the tab.
          else if(!t.sending){while(t.hear());t.shared.save();if(!t.shared.dirty){t.live=false;t.remote.close();d.tabs.splice(d.tabs.indexOf(t),1);open(d);found.restarts++;did='restarts'}}break
        // Throwing everything away. Words another tab or device adds to it afterwards are kept.
        case 16:if(!t.sending && !random(3) && (body(t) || t.shared.draft.others?.length)){
          t.shared.save();for(const did of t.shared.held())over.add(did);for(const x of t.knows)used.add(x);const all=[t.shared.draft,...t.shared.draft.others??[]].map(v=>v.body)
          for(const w of words)if(all.some(b=>b.includes(w)))thrown.add(w)
          t.shared.discardAll();const end=t.shared.pending().at(-1);if(end)for(const text of all)unheard.push([end.id+end.at,new Set(t.knows),text])
          void t.remote.sync();found.thrown++;did='discards';await turn()}break
        case 15:if(net.length){did='answer';await deliver(5)}break
      }
      if(net.length && random(3))await deliver(8)
      if(run===trace && did)log.push('D'+devices.indexOf(d)+'T'+d.tabs.indexOf(t)+' '+did+' -> "'+body(t)+'" '+(hidden(t)?'ANON':'named')+' '+JSON.stringify((t.shared.draft.others??[]).map(v=>v.body+(v.anonymous?'*':''))))
      // Nobody's box may lose its tick by itself while the same text is on screen.
      // On an empty page too, unless whoever published or threw away a draft since knew of that tick.
      for(const [x,text,hid,own] of was)if([...x.knows].some(k=>k.text==='' && !used.has(k)) && hid && !text && x.live && !hidden(x) && !unticks.length && !over.has(own))note('flipped',['empty',body(x)])
      for(const [x,text,hid] of was)if(hid && text && x.live && body(x).startsWith(text) && !hidden(x) && !unticks.some(u=>body(x).startsWith(u.text) && u.text) && unticks.length===before)note('flipped',[text,body(x)])
    }
    const all=()=>devices.flatMap(d=>d.tabs)
    /** Everyone is online and has heard everything. */
    async function settle(){
      const start=messages
      for(const d of devices)d.offline=false
      let last=''
      for(let i=0;i<40;i++){
        while(net.length)await deliver()
        for(const t of all()){while(t.hear());if(t.shared.dirty)t.shared.save()}
        for(const t of all()){t.remote.refresh();await turn();while(net.length)await deliver();while(t.hear());}
        // Loading stores the draft again, which the other tabs hear of. That alone is no news.
        for(let quiet=false,start=messages;!quiet && messages-start<20000;){quiet=true;for(const t of all())while(t.hear())quiet=false}
        const now=JSON.stringify([all().map(t=>[body(t),t.shared.texts?.(t.shared.draft),hidden(t),(t.shared.draft.others??[]).map(v=>[v.body,v.anonymous])]),srv.draft?.body,srv.revision])
        if(messages-start>=20000)break
        if(now===last && !all().some(t=>t.shared.dirty)){found.messages=Math.max(found.messages,messages-start);return}
        last=now
      }
      if(run===trace)log.push(...all().map(t=>'last '+view(t)+' '+JSON.stringify(t.shared.draft.picked)+JSON.stringify(t.shared.draft.clock)),'server '+srv.revision+JSON.stringify(srv.draft)+JSON.stringify(srv.ended))
      note('stuck','never agrees')
    }
    const view=t=>JSON.stringify([body(t),hidden(t),t.shared.texts?.(t.shared.draft),(t.shared.draft.others??[]).map(v=>[v.body,v.anonymous==='yes'])])
    const agree=()=>{if(new Set(all().map(view)).size>1)note('differ',all().map(view))}
    await settle()
    if(run===trace)log.push('settled '+view(all()[0]),...all().map(t=>JSON.stringify({clock:t.shared.draft.clock,did:t.shared.draft.did,picked:t.shared.draft.picked,rev:t.remote.revision,busy:t.remote.busy,held:t.remote.held,sending:t.sending,loaded:t.remote.loaded,known:t.remote.known.slice(0,60)})),'server '+JSON.stringify(srv.draft)?.slice(0,700),'ended '+JSON.stringify(srv.ended))
    agree()
    const kept=[...srv.posts.map(p=>p.body),body(all()[0]),...(all()[0].shared.draft.others??[]).map(v=>v.body)].join('|')
    if(words.some(w=>!kept.includes(w) && !thrown.has(w)))note('lostWords',words.filter(w=>!kept.includes(w) && !thrown.has(w)))
    const one=all()[0]
    if((one.shared.draft.others??[]).length)found.merges++
    if(body(one) && owed(body(one)) && !hidden(one))note('named',body(one))
    for(const v of one.shared.draft.others??[])if(owed(v.body) && v.anonymous!=='yes')note('asideNamed',v.body)
    if(!ticks.length && all().some(hidden))note('forged',body(one))
    // The writer's own choice still counts: one untick, seen by all, holds everywhere, also after more typing.
    if(body(one) && hidden(one)){
      const t=all()[random(all().length)],aside=(t.shared.draft.others??[]).filter(v=>v.anonymous==='yes').map(v=>v.body)
      t.shared.pick('anonymous',null);t.shared.save();await settle()
      const other=all()[random(all().length)],text=body(other)
      other.shared.touch();edit(other.shared.draft,text+'<end>','insertText');other.shared.save();await settle();agree()
      if(all().some(hidden) || body(one)!==text+'<end>')note('returned',body(one))
      if((one.shared.draft.others??[]).some(v=>aside.includes(v.body) && v.anonymous!=='yes'))note('asideNamed',aside)
      // The server must accept that choice too, from any page.
      if(all().some(t=>refuses(t.shared.sending())))note('blocked',body(one))
    }
    for(const t of all())t.remote.close()
  }
  return {found,first}
}
export const never=['named','flipped','publishedNamed','lostWords','twice','differ','stuck','returned','asideNamed','forged','blocked']
