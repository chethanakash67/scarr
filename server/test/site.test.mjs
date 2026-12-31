// Runs the built website as a public site and reads it like a search engine: no scripts, no cookies.
// Needs `npm run build` in client, and the API running against a disposable longhand_test database.
import {after,before,test} from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {request} from 'node:http'
import {createServer as httpServer} from 'node:http'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import {setup} from './support.mjs'

const origin='https://example.test',client=fileURLToPath(new URL('../../client/',import.meta.url)),running=[]
const api='http://127.0.0.1:'+(process.env.PORT||4000)
async function freePort(){const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');const {port}=s.address();s.close();await once(s,'close');return port}
async function website(extra={}){
  const port=await freePort()
  const child=spawn(process.execPath,['server.mjs','--production'],{cwd:client,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_ENV:'production',WEB_PORT:String(port),API_ORIGIN:api,CLIENT_ORIGIN:origin,
    RENDER_EXTERNAL_HOSTNAME:'scarr-test.onrender.com',SCARR_POLICIES:'approved',SCARR_TOPICS:'career,travel',SCARR_MEASURE:'',GOOGLE_SITE_VERIFICATION:'proof-123',IS_PULL_REQUEST:'false',...extra}})
  running.push(child)
  let said='';for(const s of [child.stdout,child.stderr])s.on('data',d=>said+=d)
  const get=(path,{host='example.test',method='GET',headers={}}={})=>new Promise((ok,no)=>{
    const r=request({port,host:'127.0.0.1',path,method,headers:{host,...headers}},res=>{let text='';res.setEncoding('utf8').on('data',d=>text+=d).on('end',()=>ok({status:res.statusCode,headers:res.headers,text}))})
    r.on('error',no).end()
  })
  for(let i=0;i<120;i++){try{await get('/robots.txt');return get}catch{await new Promise(r=>setTimeout(r,250))}}
  throw Error('the website did not start: '+said.slice(-500))
}
let site,trialSite,downSite
before(async()=>{[site,trialSite,downSite]=await Promise.all([website(),website({IS_PULL_REQUEST:'true',SCARR_POLICIES:'draft'}),website({SCARR_POLICIES:'',API_ORIGIN:'http://127.0.0.1:'+await freePort()})])})
after(()=>running.forEach(c=>c.kill()))

const plain=s=>s.replace(/&#x([0-9a-f]+);/gi,(_,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&#(\d+);/g,(_,d)=>String.fromCodePoint(+d)).replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&')
function read(html){
  const head=html.slice(0,html.indexOf('</head>')),all=re=>[...head.matchAll(re)].map(m=>plain(m[1]))
  const facts=[...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(m=>JSON.parse(m[1]))
  return {titles:all(/<title>(.*?)<\/title>/g),descriptions:all(/<meta name="description" content="([^"]*)"/g),canonicals:all(/<link rel="canonical" href="([^"]*)"/g),robots:all(/<meta name="robots" content="([^"]*)"/g),
    og:Object.fromEntries([...head.matchAll(/<meta property="(og:[a-z:_]+)" content="([^"]*)"/g)].map(m=>[m[1],plain(m[2])])),
    h1:[...html.matchAll(/<h1[^>]*>(.*?)<\/h1>/gs)].map(m=>plain(m[1].replace(/<[^>]+>/g,''))),facts,kinds:facts.map(f=>f['@type']),
    links:[...html.matchAll(/<a [^>]*href="([^"]*)"/g)].map(m=>plain(m[1]))}
}
const same=(a,b)=>new URL(a).href===new URL(b).href
const locs=xml=>[...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>plain(m[1]))
async function sitemap(){
  const index=await site('/sitemap.xml');assert.equal(index.status,200);assert.match(index.text,/^<\?xml[^>]+>\s*<sitemapindex /)
  const files=locs(index.text),listed=[]
  for(const file of files){
    assert.ok(file.startsWith(origin+'/sitemap-'),file)
    const r=await site(file.slice(origin.length));assert.equal(r.status,200,file);assert.match(r.headers['content-type'],/xml/);assert.match(r.text,/^<\?xml[^>]+>\s*<urlset /);assert.doesNotMatch(r.text,/lastmod|priority|changefreq/)
    listed.push(...locs(r.text))
  }
  assert.equal(new Set(listed).size,listed.length);return {files,listed}
}
async function several(list,work){const todo=[...list];await Promise.all([1,2,3,4].map(async()=>{for(let x;x=todo.shift();)await work(x)}))}
const words=' I missed the last bus on my first day and walked home in the rain, laughing at myself the whole way.'
const typed=body=>({body,used_voice:false,keystroke_log:[...body].map((c,i)=>[i?120+i%90:0,'c'])})

test('every listed page can be reached by following links, and says so about itself',()=>setup(async({pool,t,add,story})=>{
  const people=await Promise.all(['kim','ann','raj'].map(n=>add(n))),mine=[]
  for(let i=0;i<20;i++)mine.push(await story(people[i%3],'Day '+i+' of '+t+' began badly.'+words,'career','first-job'))
  const quiet=await add('quiet'),leaving=await add('leaving'),stopped=await add('stopped'),ghost=await add('ghost')
  const gone=await story(leaving,t+' leaving.'+words),off=await story(stopped,t+' stopped.'+words),removed=await story(people[0],t+' removed.'+words)
  const secret=(await ghost.as('/posts','POST',{...typed(t+' secret.'+words),anonymous:true,tags:['career']},201)).id
  await pool.query('UPDATE users SET delete_after=now()+interval \'9 days\' WHERE id=$1',[leaving.id])
  await pool.query('UPDATE users SET suspended_at=now() WHERE id=$1',[stopped.id])
  await pool.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[removed])
  const {files,listed}=await sitemap(),url=p=>origin+p
  assert.deepEqual(files.map(f=>f.slice(origin.length)).filter(f=>!/-(stories|people)-\d+\.xml$/.test(f)),['/sitemap-pages.xml'])
  for(const p of ['/','/stories','/how-it-works','/topics','/topics/career','/privacy','/terms','/guidelines',...[...mine,secret].map(id=>'/post/'+id),...people.map(p=>'/u/'+p.name)])assert.ok(listed.includes(url(p)),'missing '+p)
  for(const p of ['/write','/notifications','/topics/travel',...[gone,off,removed].map(id=>'/post/'+id),...[quiet,leaving,stopped,ghost].map(p=>'/u/'+p.name)])assert.ok(!listed.includes(url(p)),'should not list '+p)

  // Only real links, starting at the front page.
  const seen=new Map(),todo=['/']
  while(todo.length)await several(todo.splice(0),async path=>{
    if(seen.has(path))return
    seen.set(path,null)
    const r=await site(path),at=path.split('?')[0]
    seen.set(path,{status:r.status,...read(r.text)})
    if(/^\/(post\/|u\/)/.test(at) && ![...mine,secret].some(id=>path.includes(id)))return
    for(const l of seen.get(path).links){
      const u=new URL(l,origin+path)
      // Filters are views of the same stories. The rest of the site must be reachable without them.
      if(u.origin===origin && !(u.pathname==='/' && u.search) && !/^\/api/.test(u.pathname) && !seen.has(u.pathname+u.search) && !todo.includes(u.pathname+u.search))todo.push(u.pathname+u.search)
    }
  })
  for(const u of listed)assert.ok(seen.has(u.slice(origin.length)),'nothing links to '+u)
  for(const [path,p] of seen)assert.equal(p.status,200,'broken link '+path)

  const titles=new Map()
  await several(listed,async u=>{
    const path=u.slice(origin.length),p=seen.get(path)
    assert.equal(p.titles.length,1,path);assert.equal(p.descriptions.length,1,path);assert.equal(p.h1.length,1,path+' '+p.h1);assert.ok(p.h1[0].length>2)
    assert.equal(p.canonicals.length,1,path);assert.ok(same(p.canonicals[0],u),path+' '+p.canonicals[0]);assert.ok(same(p.og['og:url'],u),path)
    assert.deepEqual(p.robots,['index, follow, max-image-preview:large'],path)
    assert.ok(p.og['og:image'].startsWith(origin+'/') && p.og['og:image:alt'] && p.og['og:title'] && p.og['og:type'],path)
    assert.doesNotMatch(JSON.stringify(p),/localhost|127\.0\.0\.1/,path)
    titles.set(p.titles[0],[...titles.get(p.titles[0])??[],path])
  })
  for(const id of [...mine,secret])assert.equal(titles.get(seen.get('/post/'+id).titles[0]).length,1,'two stories share a title')
  // Pages after the first are listed by themselves and only reached by links.
  const second=seen.get('/stories?page=2');assert.ok(same(second.canonicals[0],url('/stories?page=2')));assert.match(second.robots[0],/^index/);assert.ok(!listed.includes(url('/stories?page=2')))
  assert.ok(seen.has('/topics/career?page=2') || mine.length<=8);assert.match(seen.get('/topics/career?page=2').titles[0],/page 2/)
  // The same story on two pages of the archive would mean it was counted twice.
  const inArchive=[...seen].filter(([p])=>/^\/stories(\?|$)/.test(p)).flatMap(([,p])=>[...new Set(p.links.filter(l=>l.startsWith('/post/')))])
  assert.equal(new Set(inArchive).size,inArchive.length);for(const id of [...mine,secret])assert.ok(inArchive.includes('/post/'+id))
}))

test('views, private pages and people without named stories are not listed, and nothing gives a reason',()=>setup(async({pool,t,add,story})=>{
  const kim=await add('kim'),ghost=await add('ghost'),stopped=await add('stopped'),quiet=await add('quiet')
  const named=await story(kim,t+' named.'+words,'travel'),off=await story(stopped,t+' off.'+words)
  await ghost.as('/posts','POST',{...typed(t+' ghostly.'+words),anonymous:true},201)
  await pool.query('UPDATE users SET suspended_at=now() WHERE id=$1',[stopped.id])
  const noindex=['/?sort=top','/?sort=following','/?sort=for-you','/?q=zebra'+t,'/?q=zebra'+t+'&in=people','/?tag=career','/?type=memory','/?sort=latest&tag=career','/?sort=latest&sort=top','/?tag=a&tag=b','/?sort=nonsense','/?in=people',
    '/write','/write?from='+named+'&anonymous=1','/notifications','/topics/travel','/post/'+off,'/u/'+stopped.name,'/u/'+ghost.name,'/u/'+quiet.name]
  await several(noindex,async path=>{
    const r=await site(path),p=read(r.text);assert.equal(r.status,200,path);assert.match(p.robots.join(),/^noindex/,path);assert.equal(p.canonicals.length,0,path);assert.equal(p.titles.length,1)
    assert.doesNotMatch(r.text.slice(0,r.text.indexOf('</head>')),/zebra/,'a search is repeated in '+path)
    assert.ok(!p.kinds.some(k=>['SocialMediaPosting','ProfilePage','WebSite'].includes(k)),path+' '+p.kinds)
  })
  // Whether someone wrote anonymously, or nothing at all, looks the same.
  const shape=async name=>read((await site('/u/'+name)).text)
  const [a,b]=[await shape(ghost.name),await shape(quiet.name)];assert.equal(a.descriptions[0].replaceAll('ghost','quiet'),b.descriptions[0]);assert.deepEqual(a.robots,b.robots)
  for(const [path,to] of [['/','/'],['/?sort=latest','/'],['/?utm_source=mail&fbclid=1','/'],['/?sort=latest&utm_source=x','/'],['/post/'+named+'?utm_source=a&comment=1','/post/'+named],['/u/'+kim.name.toUpperCase()+'?ref=1','/u/'+kim.name],['/stories?utm_medium=x','/stories']]){
    const p=read((await site(path)).text);assert.ok(same(p.canonicals[0],origin+to),path+' '+p.canonicals);assert.match(p.robots[0],/^index/)}
  for(const path of ['/post/'+crypto.randomUUID(),'/post/nonsense','/u/nobody_'+t,'/topics/nothing','/topics/constructor','/stories?page=0','/stories?page=-1','/stories?page=02','/stories?page=2.5','/stories?page=99999','/stories?page=2&page=3','/stories?page=','/sitemap-stories-999.xml','/sitemap-stories-0.xml','/sitemap-people-x.xml'])assert.equal((await site(path)).status,404,path)
  for(const [path,to] of [['/stories?page=1','/stories']]){const r=await site(path);assert.equal(r.status,308);assert.equal(new URL(r.headers.location,origin).pathname+new URL(r.headers.location,origin).search,to)}
}))

test('facts for search engines match the page, cannot break out of it and never describe an anonymous writer',()=>setup(async({pool,t,add,story})=>{
  const kim=await add('kim'),ghost=await add('ghost'),photo=crypto.randomUUID()
  await pool.query("UPDATE users SET display_name='Kim </script><b>',headline='Notes & <i>things</i>',birthday_visible=birthday_visible WHERE id=$1",[kim.id]).catch(()=>pool.query("UPDATE users SET display_name='Kim </script><b>',headline='Notes & <i>things</i>' WHERE id=$1",[kim.id]))
  await pool.query("UPDATE users SET display_name='Zebulon Quark',headline='Zebulon writes',avatar_version=$2 WHERE id=$1",[ghost.id,photo])
  const body=t+' said "stop" </script><script>alert(1)</script> & left.\n\n  Then <b>it</b> rained \u2028 all night. '+words
  const id=await story(kim,body,'career'),html=(await site('/post/'+id)).text,p=read(html),post=p.facts.find(f=>f['@type']==='SocialMediaPosting')
  assert.deepEqual({...post,datePublished:0},{'@context':'https://schema.org','@type':'SocialMediaPosting','@id':origin+'/post/'+id+'#post',url:origin+'/post/'+id,mainEntityOfPage:origin+'/post/'+id,
    author:{'@type':'Person',name:'Kim </script><b>',url:origin+'/u/'+kim.name},datePublished:0,text:body})
  assert.ok(Math.abs(Date.parse(post.datePublished)-Date.now())<9e5);assert.doesNotMatch(html,/<script>alert/)
  assert.doesNotMatch(html,/"score":[0-9]|keystroke|score_breakdown/)
  const trail=p.facts.find(f=>f['@type']==='BreadcrumbList').itemListElement
  assert.deepEqual(trail.map(x=>x.position),[1,2,3]);assert.equal(trail[0].item,origin+'/');assert.equal(trail[2].item,undefined)
  assert.ok(html.includes(new Date().toISOString().slice(0,8)),'the date is on the page')
  const writer=read((await site('/u/'+kim.name)).text).facts.find(f=>f['@type']==='ProfilePage')
  assert.deepEqual(writer,{'@context':'https://schema.org','@type':'ProfilePage',url:origin+'/u/'+kim.name,mainEntity:{'@type':'Person','@id':origin+'/u/'+kim.name+'#person',name:'Kim </script><b>',alternateName:'@'+kim.name,url:origin+'/u/'+kim.name,description:'Notes & <i>things</i>'}})
  assert.deepEqual(read((await site('/')).text).facts.map(f=>f.url??f['@type']),[origin+'/'])

  const hidden=(await ghost.as('/posts','POST',{...typed(t+' hidden thing.'+words),anonymous:true,tags:['career']},201)).id
  for(const who of ['',ghost.cookie]){
    const page=(await site('/post/'+hidden,{headers:who?{cookie:who}:{}})).text,a=read(page)
    assert.deepEqual(a.kinds,['BreadcrumbList']);assert.match(a.titles[0],/ · Anonymous on Scarr$/);assert.equal(a.og['og:image'],origin+'/share.png');assert.match(a.robots[0],/^index/)
    if(!who)for(const s of [ghost.id,ghost.name,'Zebulon',photo])assert.ok(!page.includes(s),'the writer shows in the page')
  }
  for(const path of ['/stories','/topics/career','/sitemap-stories-1.xml','/sitemap-people-1.xml','/'])for(const s of [ghost.id,ghost.name,'Zebulon',photo])assert.ok(!(await site(path)).text.includes(s),path)
  // Nothing about the anonymous story may change when its writer is suspended or leaves.
  const before=read((await site('/post/'+hidden)).text);await pool.query('UPDATE users SET suspended_at=now() WHERE id=$1',[ghost.id])
  const then=read((await site('/post/'+hidden)).text);assert.deepEqual([then.titles,then.robots,then.canonicals,then.kinds],[before.titles,before.robots,before.canonicals,before.kinds])
  assert.ok((await sitemap()).listed.includes(origin+'/post/'+hidden))
}))

test('a story and its writer leave and come back with every change to them, on the page, in lists and in pictures',()=>setup(async({pool,t,add,story})=>{
  const kim=await add('kim'),ann=await add('ann'),id=await story(kim,t+' comes and goes.'+words,'career'),answer=await story(ann,t+' answers it.'+words)
  await pool.query('UPDATE posts SET related_to=$2 WHERE id=$1',[answer,id])
  const page='/post/'+id,person='/u/'+kim.name
  const look=async()=>{
    const [p,u,pic,map,list,topic,other]=await Promise.all([site(page),site(person),site(person+'/opengraph-image'),sitemap(),site('/stories'),site('/topics/career'),site('/post/'+answer)])
    return {story:p.status,writer:u.status,listed:/^index/.test(read(u.text).robots[0]??''),picture:pic.status,map:[page,person].map(x=>map.listed.includes(origin+x)),links:[list,topic,other].map(r=>r.text.includes(id))}
  }
  const there={story:200,writer:200,listed:true,picture:200,map:[true,true],links:[true,true,true]},gone={story:404,writer:200,listed:false,picture:200,map:[false,false],links:[false,false,false]}
  const change=(sql,...v)=>pool.query(sql,v)
  const fits=async(want,when)=>assert.deepEqual(await look(),want,when)
  await fits(there,'published')
  await change('UPDATE posts SET deleted_at=now(),hidden_at=now() WHERE id=$1',id);await fits(gone,'hidden by a moderator')
  await change('UPDATE posts SET deleted_at=null,hidden_at=null WHERE id=$1',id);await fits(there,'put back')
  await change('UPDATE users SET suspended_at=now() WHERE id=$1',kim.id);const s=await look();assert.deepEqual([s.listed,s.map,s.links.slice(0,2)],[false,[false,false],[false,false]],'suspended')
  await change('UPDATE users SET suspended_at=null WHERE id=$1',kim.id);await fits(there,'allowed again')
  await change("UPDATE users SET delete_after=now()+interval '30 days' WHERE id=$1",kim.id);await change('UPDATE posts SET deleted_at=now() WHERE id=$1',id)
  await fits({...gone,writer:404,picture:404},'account closing')
  await change('UPDATE users SET delete_after=null WHERE id=$1',kim.id);await change('UPDATE posts SET deleted_at=null WHERE id=$1',id);await fits(there,'account kept after all')
  await change('DELETE FROM users WHERE id=$1',kim.id);await fits({...gone,writer:404,picture:404},'account deleted')
  assert.equal((await site('/post/'+answer)).status,200,'the answer stays')
}))

test('a story does not wait for what stands beside it',()=>setup(async({t,add,story})=>{
  const id=await story(await add('kim'),t+' stands alone.'+words,'career')
  let beside='hangs'
  // The real API, except that related stories and topics never answer, or answer with an error.
  const half=httpServer(async(q,s)=>{
    if(/\/related|^\/topics/.test(q.url)){if(beside==='fails')s.writeHead(500).end('{}');return}
    const r=await fetch(api+q.url,{headers:{cookie:q.headers.cookie??''}});s.writeHead(r.status,{'content-type':'application/json'}).end(await r.text())
  }).listen(0,'127.0.0.1');await once(half,'listening')
  try{
    const get=await website({API_ORIGIN:'http://127.0.0.1:'+half.address().port})
    for(beside of ['hangs','fails'])for(const [path,has] of [['/post/'+id,t+' stands alone.'],['/','<article'],['/stories','<h1']]){
      const start=Date.now(),r=await get(path);assert.equal(r.status,200,path+' '+beside);assert.ok(r.text.includes(has),path);assert.ok(Date.now()-start<6000,path+' took '+(Date.now()-start))
      assert.match(read(r.text).robots[0],/^index/)
    }
    // The main thing missing is another matter.
    assert.ok((await get('/topics/career')).status>=500);assert.equal((await get('/sitemap-pages.xml')).status,503)
  }finally{half.closeAllConnections();half.close()}
}))

test('every sitemap file the list names can be opened, up to the last number, and nothing else is asked for',async()=>{
  const asked=[],mine=[1,9,99,999,9999,10000,10001,49999,50000];let files={posts:mine,people:mine},names=['a'],broken=0
  const api=httpServer((q,s)=>{
    asked.push(q.url);if(broken){s.writeHead(broken,{'content-type':'application/json'}).end('{}');return}
    const at=new URL(q.url,'http://x').searchParams,n=+at.get('file')
    s.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(!at.has('file')?{files}:{posts:at.get('kind')==='posts' && mine.includes(n)?names:[],people:at.get('kind')==='people' && mine.includes(n)?names:[]}))
  }).listen(0,'127.0.0.1');await once(api,'listening')
  try{
    const get=await website({API_ORIGIN:'http://127.0.0.1:'+api.address().port}),list=locs((await get('/sitemap.xml')).text)
    assert.equal(list.length,1+2*mine.length)
    for(const address of list.slice(1)){const r=await get(address.slice(origin.length));assert.equal(r.status,200,address);assert.match(r.headers['content-type'],/xml/);assert.equal(locs(r.text).length,1);assert.match(r.text,/<\/urlset>\s*$/)}
    // Numbers that can't exist are refused here. The API and the database never hear of them.
    asked.length=0
    for(const kind of ['stories','people'])for(const n of ['0','50001','-1','1.5','01','00001','','x','1x','1e3','99999','123456','9'.repeat(30),'%31','1%00','1/2']){const r=await get('/sitemap-'+kind+'-'+n+'.xml');assert.ok([400,404].includes(r.status),kind+' '+n+' '+r.status);assert.doesNotMatch(r.text,/<urlset/)}
    for(const path of ['/sitemap-other-1.xml','/sitemap-part/stories/50001','/sitemap-part/other/1'])assert.equal((await get(path)).status,404,path)
    assert.deepEqual(asked.filter(u=>u.startsWith('/public-pages')),[])
    assert.equal((await get('/sitemap-stories-48000.xml')).status,404,'a file with nothing in it')
    // The most one list may name, with the fixed pages: 50,000. One more and it says so instead of leaving some out.
    files={posts:Array.from({length:25000},(_,i)=>i+1),people:Array.from({length:24999},(_,i)=>i+1)}
    const full=await get('/sitemap.xml');assert.equal(full.status,200);assert.equal(locs(full.text).length,50000);assert.ok(Buffer.byteLength(full.text)<50*1024*1024)
    files.people.push(25000);const over=await get('/sitemap.xml');assert.equal(over.status,503);assert.doesNotMatch(over.text,/<sitemapindex/);assert.equal(over.headers['retry-after'],'120')
    files={posts:[1,50001],people:[]};assert.equal((await get('/sitemap.xml')).status,503,'never names a file that is not served')
    names=Array.from({length:50001},(_,i)=>'a'+i);assert.equal((await get('/sitemap-stories-1.xml')).status,503)
    names=Array.from({length:10000},(_,i)=>i+'x'.repeat(5500));assert.equal((await get('/sitemap-stories-1.xml')).status,503,'over 50 MB')
    broken=500;for(const path of ['/sitemap.xml','/sitemap-stories-1.xml','/sitemap-people-50000.xml']){const r=await get(path);assert.equal(r.status,503,path);assert.doesNotMatch(r.text,/<urlset|<sitemapindex/)}
  }finally{api.closeAllConnections();api.close()}
})

test('policy pages are missing, a draft or listed, as the owner decided',async()=>{
  for(const p of ['/privacy','/terms','/guidelines']){
    assert.equal((await downSite(p)).status,404,p);
    const draft=await trialSite(p);assert.equal(draft.status,200);assert.match(read(draft.text).robots[0],/^noindex/);assert.match(draft.text,/Draft for review/)
    const final=await site(p);assert.equal(final.status,200);assert.match(read(final.text).robots[0],/^index/);assert.doesNotMatch(final.text,/Draft for review/)
  }
  assert.doesNotMatch((await trialSite('/sitemap-pages.xml')).text,/privacy|terms|guidelines/)
})

test('letters of every script, long names and long first sentences make a whole heading and title',()=>setup(async({pool,t,add,story})=>{
  const kim=await add('kim');await pool.query("UPDATE users SET display_name='లక్ష్మి' WHERE id=$1",[kim.id])
  const long='word '.repeat(900)+t
  for(const [body,lang,heading] of [
    ['నేను మొదటిసారి ఒంటరిగా ప్రయాణం చేశాను. '+'రైలు చాలా ఆలస్యంగా వచ్చింది. '.repeat(4),'te','నేను మొదటిసారి ఒంటరిగా ప్రయాణం చేశాను.'],
    ['मैं पहली बार अकेले घूमने गया। '+'ट्रेन बहुत देर से आई। '.repeat(5),null,'मैं पहली बार अकेले घूमने गया।'],
    ['نمت في المحطة تلك الليلة. '+'وصل القطار متأخرا جدا. '.repeat(5),null,'نمت في المحطة تلك الليلة.'],
    ['👨‍👩‍👧‍👦 We all missed the train together. '+'It was raining. '.repeat(6),null,'👨‍👩‍👧‍👦 We all missed the train together.'],
    [long,null,'A story by లక్ష్మి'],['x'.repeat(80),null,'A story by లక్ష్మి']]){
    const id=await story(kim,body),html=(await site('/post/'+id)).text,p=read(html)
    assert.deepEqual(p.h1.map(h=>h.trim()),[heading]);assert.ok(!p.titles[0].includes('\ufffd') && [...p.titles[0]].length<110,p.titles[0])
    const box=/<div class="body"([^>]*)>(.*?)<\/div>/s.exec(html);assert.equal(plain(box[2].replace(/<[^>]+>/g,'')),body,'the words changed')
    assert.equal(/ lang="([^"]+)"/.exec(box[1])?.[1]??null,lang)
  }
}))

test('one address, trial copies stay out of search, and an outage never looks like an empty site',async()=>{
  for(const host of ['scarr-test.onrender.com','www.example.test']){
    const r=await site('/post/a?x=1',{host});assert.equal(r.status,308);assert.equal(r.headers.location,origin+'/post/a?x=1')
    assert.equal((await site('/',{host,method:'HEAD'})).status,308)
    for(const [path,o] of [['/api/auth/me',{}],['/robots.txt',{method:'POST'}]])assert.notEqual((await site(path,{host,...o})).status,308,path)
  }
  for(const host of ['evil.test','127.0.0.1'])assert.equal((await site('/robots.txt',{host})).status,200)
  assert.ok(!(await site('/',{host:'evil.test'})).text.includes('evil.test'))
  const robots=(await site('/robots.txt')).text;assert.equal(robots.trim().replace(/\s*\n\s*/g,'|'),'User-Agent: *|Allow: /|Disallow: /api/|Sitemap: '+origin+'/sitemap.xml')
  assert.match((await site('/')).text,/<meta name="google-site-verification" content="proof-123"/)
  for(const path of ['/','/stories','/sitemap.xml','/robots.txt','/how-it-works']){
    assert.equal((await site(path)).headers['x-robots-tag'],undefined,'the real site must never send this: '+path)
    assert.equal((await trialSite(path)).headers['x-robots-tag'],'noindex',path)
  }
  assert.equal((await trialSite('/robots.txt',{host:'scarr-test.onrender.com'})).status,200)
  for(const path of ['/','/stories','/topics','/topics/career','/post/'+crypto.randomUUID(),'/u/someone'])assert.ok((await downSite(path)).status>=500,path)
  assert.ok((await downSite('/',{headers:{cookie:'longhand_session=x'}})).status>=500)
  for(const path of ['/sitemap.xml','/sitemap-pages.xml','/sitemap-stories-1.xml','/sitemap-people-1.xml']){const r=await downSite(path);assert.equal(r.status,503,path);assert.equal(r.headers['retry-after'],'120');assert.doesNotMatch(r.text,/<urlset|<sitemapindex/)}
  assert.equal((await downSite('/robots.txt')).status,200)
  const picture=await downSite('/u/someone/opengraph-image');assert.equal(picture.status,302);assert.equal(picture.headers.location,origin+'/share.png');assert.equal(picture.headers['cache-control'],'no-store')
  for(const f of ['/share.png','/icon.svg','/icon1.png','/apple-icon.png'])assert.equal((await site(f)).status,200,f)
})
