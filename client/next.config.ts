import type { NextConfig } from 'next'
import {networkInterfaces} from 'node:os'
const api=process.env.API_ORIGIN || 'http://127.0.0.1:4000'
// Development only: let a phone open the site through this computer's own addresses.
const own=Object.values(networkInterfaces()).flatMap(list=>list??[]).filter(a=>a.family==='IPv4' && !a.internal).map(a=>a.address)
const config:NextConfig={
  allowedDevOrigins:own,
  devIndicators:false, poweredByHeader:false,
  // Stops other sites from showing Scarr inside a frame and tricking members into clicking.
  async headers(){return [{source:'/((?!api/).*)',headers:[
    {key:'X-Frame-Options',value:'DENY'},{key:'X-Content-Type-Options',value:'nosniff'}
  ]}]},
  async rewrites(){return [{source:'/api/:path*',destination:api+'/:path*'}]}
}
export default config
