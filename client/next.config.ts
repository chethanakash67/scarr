import type { NextConfig } from 'next'
import {networkInterfaces} from 'node:os'
const api=process.env.API_ORIGIN || 'http://127.0.0.1:4000'
// Development only: let a phone open the site through this computer's own addresses.
const own=Object.values(networkInterfaces()).flatMap(list=>list??[]).filter(a=>a.family==='IPv4' && !a.internal).map(a=>a.address)
const config:NextConfig={
  allowedDevOrigins:own,
  devIndicators:false, poweredByHeader:false,
  async rewrites(){return [{source:'/api/:path*',destination:api+'/:path*'}]}
}
export default config
