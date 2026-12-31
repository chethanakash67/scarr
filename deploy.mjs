// Starts Scarr on a hosting platform after `npm run build`. Settings come from the platform.
// The website listens on PORT. The API stays private on this machine.
import {spawn,spawnSync} from 'node:child_process'
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {checkOrigin} from './client/host.mjs'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const env={...process.env,NODE_ENV:'production'}
function stop(message){console.error(message);process.exit(1)}
const missing=['DATABASE_URL','JWT_SECRET','CLIENT_ORIGIN'].filter(name=>!env[name])
if(missing.length)stop('Add these settings on your hosting platform: '+missing.join(', '))
try{
  const {origin,warning}=checkOrigin(env.CLIENT_ORIGIN)
  // Both parts compare and build addresses from this, so they get the same tidy one.
  env.CLIENT_ORIGIN=origin
  if(warning)console.warn(warning)
}catch(e){stop(e.message)}
if(!existsSync('server/dist/index.js') || !existsSync('client/.next/BUILD_ID'))stop('Run npm run build first.')
const api=new URL(env.API_ORIGIN||'http://127.0.0.1:4000')
const port=env.PORT||'3000'
if(port===api.port)stop('PORT '+port+' is used inside Scarr. Choose another PORT.')
if(!env.RESEND_API_KEY || !env.OTP_FROM)console.warn('RESEND_API_KEY and OTP_FROM are not both set. Nobody can sign up and administrators cannot sign in.')
if(!env.CLIENT_IP_HEADER)console.warn('CLIENT_IP_HEADER is not set. Behind a proxy, all visitors share one login limit.')

const migrated=spawnSync(process.execPath,['dist/migrate.js'],{cwd:'server',env,stdio:'inherit'})
if(migrated.status!==0)stop('The database could not be prepared. Check DATABASE_URL.')

const children=[]
let closing=false
function finish(code){
  if(closing)return
  closing=true
  for(const child of children)child.kill('SIGTERM')
  process.exitCode=code
}
function serve(folder,entry,params,extra){
  const child=spawn(process.execPath,[entry,...params],{cwd:folder,env:{...env,...extra},stdio:'inherit'})
  children.push(child)
  // Stop everything if either part stops, so the platform restarts both.
  child.on('exit',code=>{if(!closing){console.error(folder,'exited',code);finish(code||1)}})
}
process.on('SIGTERM',()=>finish(0))
process.on('SIGINT',()=>finish(0))
serve('server','dist/index.js',[],{PORT:api.port,API_HOST:'127.0.0.1',TRUST_LOOPBACK_PROXY:'true'})
for(let i=0;!closing;i++){
  if(await fetch(new URL('/auth/me',api)).then(r=>r.ok).catch(()=>false))break
  if(i===360){console.error('The API did not start.');finish(1)}
  await sleep(250)
}
if(!closing)serve('client','server.mjs',['--production'],{WEB_PORT:port})
