// Runs Next.js and records each visitor's real address for the API's rate limits.
// Next keeps an X-Forwarded-For header sent by the visitor, which would let anyone
// pick a new address for every attempt. See address.mjs for use behind a proxy.
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {visitorAddress} from './address.mjs'
import {elsewhere,trial} from './host.mjs'

const dev=!process.argv.includes('--production')
process.env.NODE_ENV=dev?'development':'production'
const port=Number(process.env.WEB_PORT||process.env.PORT)||3000
// Load Next only after the mode is set.
const {default:next}=await import('next')
let handle
const server=createServer((req,res)=>{
  // One address for every page, so a story is not listed twice. Browsers may forget this after an hour,
  // in case the site ever moves.
  const to=elsewhere(req)
  if(to){res.writeHead(308,{location:to,'cache-control':'public, max-age=3600'});res.end();return}
  if(trial())res.setHeader('X-Robots-Tag','noindex')
  req.headers['x-forwarded-for']=req.headers['x-scarr-visitor']=visitorAddress(req)
  handle(req,res)
})
const app=next({dev,port,hostname:'localhost',httpServer:server,dir:fileURLToPath(new URL('.',import.meta.url))})
handle=app.getRequestHandler()
await app.prepare()
server.once('error',error=>{console.error(error.message);process.exit(1)})
server.listen(port,()=>console.log('Scarr web ready at http://localhost:'+port))
