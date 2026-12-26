import {isIP} from 'node:net'
// The visitor's address for the API's limits. A visitor can send any header, so only
// read the one your hosting platform always overwrites. Set its name in CLIENT_IP_HEADER.
export function visitorAddress(req,header=process.env.CLIENT_IP_HEADER?.trim().toLowerCase()){
  const given=header && req.headers[header]
  return typeof given==='string' && isIP(given.trim())?given.trim():req.socket.remoteAddress
}
