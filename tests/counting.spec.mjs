// What is counted, seen from the outside. Starts its own website and API with SCARR_MEASURE=on, so run
// `npm run build` in server and client first, against a disposable longhand_test database.
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {createServer,request} from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {test,expect} from '@playwright/test'

test.setTimeout(60000)
test.use({contextOptions:{reducedMotion:'reduce'}})
const path=p=>fileURLToPath(new URL('../'+p,import.meta.url)),server=createRequire(path('server/package.json'))
const {parsed}=server('dotenv').config({path:path('server/.env'),quiet:true}),env={...parsed,...process.env}
const t='c'+randomUUID().slice(0,7),words=' I missed the last bus on my first day and walked home in the rain, laughing at myself the whole way.'
const google='https://www.google.com/',children=[],ids=[],sent=new Map(),broken=new Set(),slow=new Set()
let db,front,back,port,A,B,C,D,hidden,deleted,kim,closed,viewer,API,off
const free=async()=>{const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const {port:p}=s.address();s.close();await once(s,'close');return p}
const start=(cwd,args,extra)=>{const c=spawn(process.execPath,args,{cwd:path(cwd),stdio:'ignore',env:{...env,...extra}});children.push(c)}
const up=async url=>{for(let i=0;i<150;i++){try{await fetch(url);return}catch{await new Promise(r=>setTimeout(r,200))}}throw Error(url+' did not start')}
const listen=async handler=>{const s=createServer(handler).listen(0,'127.0.0.1');await once(s,'listening');return s}
const pass=(to,q,s)=>{const r=request({host:'127.0.0.1',port:to,path:q.url,method:q.method,headers:q.headers},a=>{s.writeHead(a.statusCode,a.headers);a.pipe(s)});r.on('error',()=>{if(s.headersSent)s.destroy();else s.writeHead(502).end()});q.pipe(r)}

test.beforeAll(async()=>{
  if(!env.DATABASE_URL || new URL(env.DATABASE_URL).pathname!=='/longhand_test')throw Error('use a disposable longhand_test database')
  db=new (server('pg').Pool)({connectionString:env.DATABASE_URL})
  const add=async name=>{const {rows:[u]}=await db.query("INSERT INTO users(username,email,password_hash,display_name,email_verified_at) VALUES($1::text,$1||'@example.invalid','x','Person '||$1,now()) RETURNING id,username",[t+name]);ids.push(u.id);return u}
  const story=async(who,text)=>(await db.query("INSERT INTO posts(user_id,body,char_count,score,score_breakdown,keystroke_log) VALUES($1,$2,char_length($2),0,'{}','[]') RETURNING id",[who.id,t+' '+text+'.'+words])).rows[0].id
  kim=await add('kim');closed=await add('closed');viewer=await add('viewer')
  D=await story(kim,'story D');C=await story(kim,'story C');B=await story(kim,'story B');A=await story(kim,'story A');hidden=await story(kim,'hidden');deleted=await story(kim,'deleted');await story(closed,'closed')
  await db.query('UPDATE posts SET deleted_at=now(),hidden_at=now() WHERE id=$1',[hidden]);await db.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[deleted])
  await db.query("UPDATE users SET delete_after=now()+interval '30 days' WHERE id=$1",[closed.id])
  viewer.cookie=server('jsonwebtoken').sign({version:0,adminOtp:false},env.JWT_SECRET,{issuer:'longhand',subject:viewer.id,expiresIn:'1h'})
  const [web,webOff]=[await free(),await free()];API=await free()
  // Between the website and its API, so an outage can be tried for one story at a time.
  back=await listen(async(q,s)=>{
    const has=set=>[...set].some(x=>q.url.includes(x))
    if(has(broken)){s.writeHead(503,{'content-type':'application/json'}).end('{}');return}
    if(has(slow))await new Promise(r=>setTimeout(r,1500))
    pass(API,q,s)
  })
  // In front of the website. Every test has a host name of its own, which tells whose counts these are.
  front=await listen((q,s)=>{
    if(q.url!=='/api/measure'){pass(q.headers.host.startsWith('off')?webOff:web,q,s);return}
    let text='';q.on('data',d=>text+=d).on('end',async()=>{
      const name=q.headers.host.split('.')[0],mine=sent.get(name)??[];sent.set(name,mine)
      mine.push({text,cookie:q.headers.cookie,referrer:q.headers.referer})
      const r=await fetch('http://127.0.0.1:'+API+'/measure',{method:'POST',headers:{'content-type':'application/json'},body:text});s.writeHead(r.status).end()
    })
  });port=front.address().port
  start('server',['dist/index.js'],{NODE_ENV:'test',PORT:String(API),SCARR_MEASURE:'on'})
  for(const [p,on] of [[web,'on'],[webOff,'']])start('client',['server.mjs','--production'],{NODE_ENV:'production',WEB_PORT:String(p),API_ORIGIN:'http://127.0.0.1:'+back.address().port,CLIENT_ORIGIN:'http://localhost:'+p,RENDER_EXTERNAL_HOSTNAME:'',SCARR_POLICIES:'draft',SCARR_TOPICS:'',SCARR_MEASURE:on})
  await Promise.all([up('http://127.0.0.1:'+API+'/auth/me'),up('http://127.0.0.1:'+web+'/robots.txt'),up('http://127.0.0.1:'+webOff+'/robots.txt')])
})
test.afterAll(async()=>{
  children.forEach(c=>c.kill());for(const s of [front,back]){s?.closeAllConnections();s?.close()}
  if(db){await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[ids]);await db.end()}
})
const site=()=>{const name='t'+randomUUID().slice(0,8);return {name,url:'http://'+name+'.localhost:'+port}}
/** Leaves Scarr, which sends what is waiting, and gives back everything that was counted in order. */
async function counted(page,name,leave=true){
  if(leave)await page.goto('about:blank')
  let n=-1;while(n!==(sent.get(name)??[]).length){n=(sent.get(name)??[]).length;await new Promise(r=>setTimeout(r,500))}
  return (sent.get(name)??[]).flatMap(b=>JSON.parse(b.text).events).filter(e=>!['LCP','INP','CLS'].includes(e.name)).map(e=>[e.name,e.page,e.detail].filter(Boolean).join(' '))
}
const only=(list,...names)=>list.filter(e=>names.includes(e.split(' ')[0]))
/** A page can be seen before its scripts have started. Whatever is going to be counted has been after this. */
const running=async page=>{await page.waitForLoadState('networkidle');await page.waitForTimeout(250)}
const arrive=async(page,url,referer)=>{const r=await page.goto(url,referer?{referer}:{});await running(page);return r}
const story=async(page,letter)=>{await expect(page.locator('article .body',{hasText:t+' story '+letter})).toBeVisible();await running(page)}
// Follows links like a reader: from a story to the archive, and from there to another story.
async function readNext(page,letter,id){
  await page.getByRole('link',{name:'Browse more stories'}).click();await page.waitForURL('**/stories')
  await page.locator('.archive .opening',{hasText:t+' story '+letter}).first().click();await page.waitForURL('**/post/'+id);await story(page,letter);await page.waitForTimeout(150)
}

for(const [size,viewport] of [['desktop',{width:1280,height:800}],['phone',{width:390,height:844}]])test('A, archive, B, back to A and forward again is one second story on a '+size,async({page})=>{
  await page.setViewportSize(viewport);const {name,url}=site()
  await arrive(page,url+'/post/'+A,google);await story(page,'A');await readNext(page,'B',B)
  await page.goBack();await page.waitForURL('**/stories');await page.waitForTimeout(150);await page.goBack();await page.waitForURL('**/post/'+A);await story(page,'A');await page.waitForTimeout(150)
  await page.goForward();await page.waitForURL('**/stories');await page.waitForTimeout(150);await page.goForward();await page.waitForURL('**/post/'+B);await story(page,'B');await page.waitForTimeout(150)
  const all=await counted(page,name)
  expect(only(all,'visit','went_on')).toEqual(['visit story search','went_on story search'])
  // Every page that was looked at is still one view.
  expect(only(all,'view')).toEqual(['view story','view stories','view story','view stories','view story','view stories','view story'])
})
test('refreshing, more stories and coming back from another site never count a second story twice',async({page})=>{
  const {name,url}=site();await arrive(page,url+'/post/'+A,google)
  for(let i=0;i<3;i++){await story(page,'A');await page.waitForTimeout(200);await page.reload()}
  await story(page,'A');expect(only(await counted(page,name,false),'went_on')).toEqual([])
  await readNext(page,'B',B);await page.reload();await story(page,'B');await page.waitForTimeout(200);await readNext(page,'C',C);await page.reload();await story(page,'C');await page.waitForTimeout(200)
  await page.goto('about:blank');await page.goBack();await story(page,'C');await page.waitForTimeout(200);await readNext(page,'A',A);await readNext(page,'D',D)
  expect(await page.evaluate(()=>'first' in JSON.parse(sessionStorage['longhand:visit']))).toBe(false)
  expect(only(await counted(page,name),'visit','went_on')).toEqual(['visit story search','went_on story search'])
})
test('a story that a refreshed page shows again is not a second story, and is read once',async({page})=>{
  // Seconds pass twenty times as fast. A simulated clock would hide that a page was refreshed.
  await page.addInitScript(()=>{const every=setInterval;window.setInterval=(f,ms,...a)=>every(f,ms===1000?50:ms,...a)})
  const {name,url}=site();await arrive(page,url+'/post/'+A,google);await story(page,'A')
  await page.waitForTimeout(500);expect(only(await counted(page,name,false),'story_read'),'not before 20 seconds').toEqual([])
  await page.waitForTimeout(1200);await page.reload();await story(page,'A');await page.waitForTimeout(2000)
  const all=await counted(page,name);expect(only(all,'story_read')).toEqual(['story_read story']);expect(only(all,'visit','went_on')).toEqual(['visit story search'])
})
test('missing, hidden, deleted, closed and private pages count nothing at all',async({page})=>{
  const {name,url}=site(),wrong=[['/post/'+randomUUID(),404],['/post/nonsense',404],['/post/'+hidden,404],['/post/'+deleted,404],['/u/nobody_'+t,404],['/u/%20',404],['/u/'+closed.username,404],['/stories?page=99999',404],['/stories?page=0',404],['/topics/nothing',404],['/nothing',404]]
  for(const [p,status] of wrong){const r=await arrive(page,url+p,google);expect(r.status(),p).toBe(status);await page.waitForTimeout(250)}
  for(const p of ['/write','/notifications','/?q='+t]){await arrive(page,url+p,google);await page.waitForTimeout(400)}
  expect(await counted(page,name)).toEqual([]);expect(sent.has(name),'not even how fast they were').toBe(false)
})
test('a visit that began on a missing page is not counted as one, and what is opened next still is a view',async({page})=>{
  const {name,url}=site();await arrive(page,url+'/post/'+randomUUID(),google);await page.waitForTimeout(200)
  await page.evaluate(()=>{const a=document.createElement('a');a.href='/stories';document.body.append(a);a.click()});await page.waitForURL('**/stories');await page.waitForTimeout(300)
  await page.locator('.archive .opening',{hasText:t+' story A'}).first().click();await story(page,'A');await page.waitForTimeout(200);await readNext(page,'B',B)
  const all=await counted(page,name);expect(only(all,'visit','went_on')).toEqual([]);expect(only(all,'view')).toEqual(['view stories','view story','view stories','view story'])
})
test('an outage counts nothing until the story is really there, and then once, from where it began',async({page})=>{
  for(const again of ['button','refresh']){
    const {name,url}=site();broken.add(C)
    try{expect((await arrive(page,url+'/post/'+C,google)).status()).toBeGreaterThanOrEqual(500);await page.waitForTimeout(600);expect(await counted(page,name,false)).toEqual([])}finally{broken.delete(C)}
    if(again==='button')await page.getByRole('button',{name:/try again/i}).click();else await page.reload()
    await story(page,'C');await page.waitForTimeout(300)
    expect(await counted(page,name)).toEqual(['view story','visit story search'])
  }
})
test('a page that fails or is left before it appears is not counted while moving around',async({page})=>{
  const {name,url}=site();await arrive(page,url+'/stories',google);await expect(page.locator('.archive')).toBeVisible();await page.waitForTimeout(200)
  const link=l=>page.locator('.archive .opening',{hasText:t+' story '+l}).first()
  broken.add(C);slow.add(D)
  try{
    await link('C').click();await page.waitForURL('**/post/'+C);await page.waitForTimeout(500);await page.goBack();await expect(link('D')).toBeVisible();await page.waitForTimeout(300)
    await link('D').click();await page.waitForTimeout(300);await link('A').click();await page.waitForURL('**/post/'+A);await story(page,'A');await page.waitForTimeout(1900)
  }finally{broken.delete(C);slow.delete(D)}
  const all=await counted(page,name);expect(only(all,'visit','went_on')).toEqual(['visit stories search']);expect(only(all,'view').filter(v=>v==='view story')).toEqual(['view story'])
})
test('each source is counted by itself, in the database too, and a second story goes to the same one',async({browser})=>{
  const rows=async()=>Object.fromEntries((await db.query("SELECT source,visits,went_on FROM reading_visits WHERE day=(now() AT TIME ZONE 'UTC')::date AND landing='writer'")).rows.map(r=>[r.source,[r.visits,r.went_on]]))
  const before=await rows(),person='/u/'+kim.username
  const go=async(source,{q='',referer,told})=>{
    const context=await browser.newContext({reducedMotion:'reduce'}),page=await context.newPage(),{name,url}=site()
    if(told)await page.addInitScript(x=>{if(location.pathname.startsWith('/u/'))Object.defineProperty(document,'referrer',{get:()=>x})},told)
    await arrive(page,url+person+q,referer);await expect(page.locator('.profileCard, .writerGrid').first()).toBeVisible();await page.waitForTimeout(200)
    for(const l of ['A','B']){await page.goto(url+'/post/'+(l==='A'?A:B),{referer:url+person});await story(page,l)}
    expect(only(await counted(page,name),'visit','went_on')).toEqual(['visit writer '+source,'went_on writer '+source]);await context.close()
  }
  await go('search',{referer:google});await go('direct',{});await go('link',{referer:'https://mail.google.com/'});await go('paid',{referer:google,q:'?gclid=abc'})
  await go('unknown',{told:'android-app://com.google.android.googlequicksearchbox/'})
  const after=await rows();for(const s of ['search','direct','link','paid','unknown'])expect(after[s],s).toEqual([(before[s]?.[0]??0)+1,(before[s]?.[1]??0)+1])
})
test('half an hour away ends a visit',async({page})=>{
  await page.clock.install();const {name,url}=site();await arrive(page,url+'/post/'+A,google);await story(page,'A');await page.clock.runFor(200)
  await page.clock.fastForward('31:00')
  await page.getByRole('link',{name:'Browse more stories'}).click();await page.waitForURL('**/stories');await page.clock.runFor(500)
  await page.locator('.archive .opening',{hasText:t+' story B'}).first().click();await story(page,'B');await page.clock.runFor(500)
  expect(only(await counted(page,name),'visit','went_on')).toEqual(['visit story search','visit stories unknown'])
})
test('a story opened in a new tab is a view, not one more visit',async({page,context})=>{
  const {name,url}=site();await arrive(page,url+'/stories',google);await page.waitForTimeout(300)
  for(const how of ['click','script']){
    const [tab]=await Promise.all([context.waitForEvent('page'),how==='click'?page.locator('.archive .opening',{hasText:t+' story A'}).first().click({modifiers:['ControlOrMeta']}):page.evaluate(u=>{window.open(u)},url+'/post/'+B)])
    await story(tab,how==='click'?'A':'B');await tab.waitForTimeout(300);await tab.goto('about:blank')
  }
  const all=await counted(page,name);expect(only(all,'visit','went_on')).toEqual(['visit stories search']);expect(only(all,'view').sort()).toEqual(['view stories','view story','view story'])
})
test('a writer the visitor blocked is not counted, and what is sent names nobody and no story',async({page,context})=>{
  const {name,url}=site(),secrets=[A,B,kim.id,kim.username,viewer.id,viewer.username,viewer.cookie,t,'google','/post','/u/']
  await context.addCookies([{name:'longhand_session',value:viewer.cookie,url}])
  await arrive(page,url+'/post/'+A,google);await story(page,'A');await page.waitForTimeout(200);await readNext(page,'B',B)
  await db.query('INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2)',[viewer.id,kim.id])
  try{await page.goto(url+'/u/'+kim.username);await expect(page.getByText('You blocked')).toBeVisible();await page.waitForTimeout(300)}finally{await db.query('DELETE FROM blocks WHERE blocker_id=$1',[viewer.id])}
  const all=await counted(page,name);expect(only(all,'view')).toEqual(['view story','view stories','view story'])
  for(const b of sent.get(name)){expect([b.cookie,b.referrer]).toEqual([undefined,undefined]);for(const s of secrets)expect(b.text).not.toContain(s)}
})
test('visitors who ask not to be tracked are not counted, and nothing is kept in their browser',async({browser})=>{
  for(const ask of ['globalPrivacyControl','doNotTrack']){
    const context=await browser.newContext({reducedMotion:'reduce'}),page=await context.newPage(),{name,url}=site()
    await page.addInitScript(k=>Object.defineProperty(Navigator.prototype,k,{get:()=>k==='doNotTrack'?'1':true,configurable:true}),ask)
    await arrive(page,url+'/post/'+A,google);await story(page,'A');await page.waitForTimeout(200);await readNext(page,'B',B)
    expect(await page.evaluate(()=>sessionStorage.getItem('longhand:visit'))).toBeNull()
    expect(await counted(page,name)).toEqual([]);expect(sent.has(name)).toBe(false);await context.close()
  }
})
test('while counting is off nothing is sent or remembered',async({page})=>{
  const url='http://off.localhost:'+port;await arrive(page,url+'/post/'+A,google);await story(page,'A');await page.waitForTimeout(200);await readNext(page,'B',B)
  expect(await page.evaluate(()=>sessionStorage.getItem('longhand:visit'))).toBeNull();expect(await counted(page,'off')).toEqual([]);expect(sent.has('off')).toBe(false)
})
test('administrators see the share of searches that went on, and never the size of a small group',async({page})=>{
  const {url}=site(),boss=(env.ADMIN_EMAILS??'').split(',')[0].trim();if(!boss)throw Error('set ADMIN_EMAILS to a made-up address in server/.env')
  await db.query('DELETE FROM users WHERE email_key=longhand_email_key($1)',[boss])
  const {rows:[u]}=await db.query("INSERT INTO users(username,email,password_hash,email_verified_at) VALUES($1,$2,'x',now()) RETURNING id",[t+'boss',boss]);ids.push(u.id)
  await page.context().addCookies([{name:'longhand_session',value:server('jsonwebtoken').sign({version:0,adminOtp:true},env.JWT_SECRET,{issuer:'longhand',subject:u.id,expiresIn:'1h'}),url}])
  const few={visits:null,went_on:null,share:null}
  let answer={on:true,search:{visits:40,went_on:12,share:30},visits:[{source:'search',landing:'story',visits:40,went_on:12,share:30},{source:'direct',landing:'story',visits:9,went_on:null,share:null},{source:'paid',landing:'home',...few}],
    counts:[{name:'view',page:'story',detail:'',count:90}],before:[{name:'next_story',page:'story',detail:'',count:7}]}
  await page.route('**/api/admin/reading',r=>r.fulfill({json:answer}))
  const open=async()=>{await page.goto(url);await page.getByRole('button',{name:'admin',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Reading',exact:true}).click()}
  for(const [width,height] of [[1280,900],[360,740]]){
    await page.setViewportSize({width,height});await open();const panel=page.getByRole('dialog')
    await expect(panel.getByRole('group',{name:'From search to a second story'})).toContainText('12 of 40 visits that came from a search engine and began on a story');await expect(panel.getByRole('group',{name:'From search to a second story'})).toContainText('30%')
    const began=panel.getByRole('group',{name:'Where visits began'});await expect(began).toContainText('12 (30%)');await expect(began).toContainText('too few to show');await expect(began).toContainText('under 5')
    await expect(panel.getByRole('group',{name:'Counted the earlier way'})).toContainText('no share can be worked out')
    expect(await panel.evaluate(d=>d.scrollWidth<=d.clientWidth)).toBe(true)
    await page.screenshot({path:'test-results/reading-'+width+'.png'})
  }
  answer={on:true,search:few,visits:[],counts:[],before:[]};await open()
  await expect(page.getByRole('dialog')).toContainText('Not enough visits yet');await expect(page.getByRole('dialog')).not.toContainText(/NaN|0%|Infinity/)
})
