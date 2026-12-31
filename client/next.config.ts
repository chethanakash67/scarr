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
  // Titles, addresses and listing rules are in the first part of the page for every visitor.
  htmlLimitedBots:/.*/,
  async rewrites(){return [
    {source:'/api/:path*',destination:api+'/:path*'},
    // Sitemap files have to sit at the top of the site to cover all of it.
    {source:'/sitemap-:kind(stories|people)-:file(\\d+).xml',destination:'/sitemap-part/:kind/:file'}
  ]}
}
export default config
