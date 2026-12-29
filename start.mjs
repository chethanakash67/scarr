// Runs Scarr on this computer. Uses an isolated PostgreSQL cluster when no server/.env exists.
// Existing .env files are not overwritten. No system service is reconfigured.
import {existsSync,readFileSync,writeFileSync,mkdirSync,unlinkSync,readdirSync,rmSync} from 'node:fs'
import {spawnSync,spawn} from 'node:child_process'
import {randomBytes,createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {createServer} from 'node:net'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const root=process.cwd()
const win=process.platform==='win32'
const local=join(root,'.longhand')
const data=join(local,'data')
const token=()=>randomBytes(32).toString('hex')
const npm=win?'cmd.exe':'npm'
const prefix=win?['/d','/c','npm.cmd']:[]
const args=process.argv.slice(2)
// --dev rebuilds pages as files change. Each page is then slow the first time it is opened.
const dev=args.includes('--dev')
const manual=existsSync('server/.env') && !readFileSync('server/.env','utf8').startsWith('# longhand-managed-local')
function run(bin,params,cwd=root,env=process.env){
  const result=spawnSync(bin,params,{cwd,env,stdio:'inherit'})
  if(result.error)throw result.error
  if(result.status!==0)throw Error(bin+' failed ('+result.status+')')
}
function task(folder,...params){run(npm,[...prefix,...params],folder)}
// Everything the built site depends on. A changed file means a new build.
function fingerprint(){
  const hash=createHash('sha256').update(process.version+(process.env.API_ORIGIN??'')+readFileSync('client/node_modules/next/package.json','utf8'))
  const skip=new Set(['node_modules','.next','next-env.d.ts'])
  function add(folder){
    for(const entry of readdirSync(folder,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
      if(skip.has(entry.name) || entry.name.endsWith('.tsbuildinfo'))continue
      const path=folder+'/'+entry.name
      if(entry.isDirectory())add(path)
      else hash.update('\0'+path+'\0').update(readFileSync(path))
    }
  }
  add('client')
  return hash.digest('hex')
}
function buildSite(){
  const stamp='client/.next/scarr-build'
  if(existsSync(stamp) && readFileSync(stamp,'utf8')===fingerprint())return
  console.log('Preparing Scarr after an update. This can take a few minutes, but only happens once per update.')
  // Remove the stamp first, so a failed or interrupted build is never served.
  rmSync(stamp,{force:true})
  try{task('client','run','build')}
  catch{throw Error('Scarr could not be built, so it was not started. The reason is shown above.')}
  writeFileSync(stamp,fingerprint())
}
function pgStatus(){return spawnSync('pg_ctl',['-D',data,'status'],{stdio:'ignore'}).status===0}
function stop(){
  if(existsSync(join(data,'PG_VERSION')) && pgStatus())run('pg_ctl',['-D',data,'-m','fast','-w','stop'])
}
function free(port){
  return new Promise((resolve,reject)=>{
    const test=createServer()
    test.once('error',()=>reject(Error('Port '+port+' is busy. Stop the other process or use the manual setup.')))
    test.listen(port,'127.0.0.1',()=>test.close(resolve))
  })
}
async function prepare(){
  for(const tool of ['pg_ctl','initdb','psql','createdb']){
    if(spawnSync(tool,['--version'],{stdio:'ignore'}).status!==0) throw Error('Add PostgreSQL bin to PATH or use the manual setup in README.md')
  }
  mkdirSync(local,{recursive:true,mode:0o700})
  const secrets=join(local,'settings.json')
  if(!existsSync(secrets)){
    if(existsSync('server/.env') || existsSync(join(data,'PG_VERSION')))throw Error('Local settings missing. Restore .longhand first.')
    writeFileSync(secrets,JSON.stringify({admin:token(),password:token(),jwt:token()}),{mode:0o600,flag:'wx'})
  }
  const config=JSON.parse(readFileSync(secrets,'utf8'))
  if(!existsSync(join(data,'PG_VERSION'))){
    const pw=join(local,'init-password')
    writeFileSync(pw,config.admin+'\n',{mode:0o600})
    try {run('initdb',['-D',data,'-U','postgres','--auth=scram-sha-256','--encoding=UTF8','--locale=C','--pwfile='+pw])}
    finally {unlinkSync(pw)}
  }
  if(!pgStatus()){
    ownsCluster=true
    await free(55432)
    // A hidden console of its own keeps Ctrl+C in this window from killing PostgreSQL
    // before it can shut down cleanly. finish() stops it instead.
    const started=spawnSync('pg_ctl',['-D',data,'-l',join(local,'postgres.log'),'-o','-h 127.0.0.1 -p 55432','-w','start'],{stdio:'ignore',windowsHide:true})
    if(started.status!==0)throw Error('PostgreSQL did not start. See .longhand/postgres.log')
  }
  const env={...process.env,PGHOST:'127.0.0.1',PGPORT:'55432',PGUSER:'postgres',PGPASSWORD:config.admin,PGDATABASE:'postgres'}
  function exists(sql){
    const check=spawnSync('psql',['-XAt','-v','ON_ERROR_STOP=1','-c',sql],{env,encoding:'utf8'})
    if(check.status!==0)throw Error(check.stderr)
    return check.stdout.trim()==='1'
  }
  if(!exists("SELECT 1 FROM pg_roles WHERE rolname='longhand'")){
    if(!/^[a-f0-9]{64}$/.test(config.password))throw Error('Invalid settings')
    const create=spawnSync('psql',['-X','-v','ON_ERROR_STOP=1'],{env,input:"CREATE ROLE longhand LOGIN PASSWORD '"+config.password+"';\n"})
    if(create.status!==0)throw Error('Could not create development role')
  }
  if(!exists("SELECT 1 FROM pg_database WHERE datname='longhand'"))run('createdb',['-O','longhand','longhand'],root,env)
  if(!existsSync('server/.env'))writeFileSync('server/.env',
    '# longhand-managed-local\nDATABASE_URL=postgresql://longhand:'+config.password+'@127.0.0.1:55432/longhand\nJWT_SECRET='+config.jwt+'\nPORT=4000\nTRUST_LOOPBACK_PROXY=true\nCLIENT_ORIGIN=http://localhost:3000\nRESEND_API_KEY=\nOTP_FROM=\nGOOGLE_CLIENT_ID=\nADMIN_EMAILS=\n',{mode:0o600,flag:'wx'})
}
// The policy pages are drafts for you to review. A public site doesn't show them.
process.env.SCARR_POLICIES??='draft'
const children=[]
function serve(folder,entry,params){
  const child=spawn(process.execPath,[entry,...params],{cwd:folder,stdio:'inherit'})
  children.push(child)
  child.on('exit',code=>{if(!closing){console.error(folder,'exited',code);finish(code??1)}})
}
let closing=false, ownsCluster=false
function finish(code){
  if(closing)return
  closing=true
  for(const child of children)child.kill()
  if(ownsCluster)stop()
  process.exitCode=code
}
async function start(){
  if(args.includes('--stop')){stop();return}
  if(manual)throw Error('Custom server/.env found. To protect your database, use the manual steps in README.md.')
  await free(3000);await free(4000)
  if(!existsSync('client/.env.local'))writeFileSync('client/.env.local',readFileSync('client/.env.example'),{flag:'wx'})
  for(const app of ['server','client']){
    if(!existsSync(app+'/node_modules') || args.includes('--install'))task(app,'install')
  }
  task('server','run','build')
  task('server','test')
  if(dev)task('client','run','typecheck')
  else buildSite()
  await prepare()
  ownsCluster=true
  task('server','run','migrate')
  serve('server','dist/index.js',[])
  for(let i=0;i<360;i++){
    if(closing)return
    if(await fetch('http://127.0.0.1:4000/auth/me').then(r=>r.ok).catch(()=>false))break
    if(i===359)throw Error('API did not start')
    await sleep(250)
  }
  serve('client','server.mjs',dev?[]:['--production'])
  console.log('Open Scarr at http://localhost:3000 once the web is ready. Press Ctrl+C to stop.')
}
process.on('SIGINT',()=>finish(0))
process.on('SIGTERM',()=>finish(0))
// Closing the window. Windows allows a few seconds to finish.
process.on('SIGHUP',()=>finish(0))
start().catch(err=>{console.error(err.message);finish(1)})
