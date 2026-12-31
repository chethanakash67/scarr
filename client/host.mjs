// Which address Scarr answers at. Used by deploy.mjs before anything starts and by server.mjs.
const local=host=>host==='localhost' || host.endsWith('.localhost') || host==='[::1]' || /^(127|10|0)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\./.test(host)

/** Checks CLIENT_ORIGIN for a public site. Pages, sitemaps and share previews are all built from it,
 * so a wrong value would send search engines and visitors somewhere else. */
export function checkOrigin(value){
  let url
  try{url=new URL(value)}catch{throw Error('CLIENT_ORIGIN must be a full address, such as https://example.com')}
  if(!['http:','https:'].includes(url.protocol))throw Error('CLIENT_ORIGIN must start with https://')
  if(url.username || url.password || url.search || url.hash || url.pathname!=='/' || /[?#]/.test(value))throw Error('CLIENT_ORIGIN must be only the address, such as https://example.com, with nothing after it.')
  if(local(url.hostname))throw Error('CLIENT_ORIGIN is an address on this computer. Use the public one, such as https://example.com')
  if(url.protocol!=='https:')throw Error('CLIENT_ORIGIN must start with https:// on a public site.')
  return {origin:url.origin,
    warning:url.hostname.endsWith('.onrender.com')?'CLIENT_ORIGIN is the hosting address. If you have your own domain, set it there, so search engines list that one.':''}
}
/** Where a request that came to another address of this site belongs, or null when it is fine where it
 * is. Only addresses known from the settings are moved, never whatever a request claims to be. */
export function elsewhere({method,url,headers},env=process.env){
  if(env.IS_PULL_REQUEST==='true' || (method!=='GET' && method!=='HEAD'))return null
  if(!url?.startsWith('/') || /^\/(api|_next)(\/|$)/.test(url))return null
  let main
  try{main=new URL(env.CLIENT_ORIGIN)}catch{return null}
  if(local(main.hostname))return null
  const host=(headers.host??'').toLowerCase().replace(/:(80|443)$/,'')
  if(host===main.host)return null
  const others=[main.host.startsWith('www.')?main.host.slice(4):'www.'+main.host,env.RENDER_EXTERNAL_HOSTNAME?.toLowerCase()]
  return others.includes(host)?main.origin+url:null
}
/** A trial deployment of a change is public but must never be listed. The real site must never say this. */
export const trial=(env=process.env)=>env.IS_PULL_REQUEST==='true'
