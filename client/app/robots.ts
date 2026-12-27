import type {MetadataRoute} from 'next'
// Made for each request, because the public address comes from the server's settings.
export const dynamic='force-dynamic'
export default function robots():MetadataRoute.Robots{
  const site=new URL(process.env.CLIENT_ORIGIN||'http://localhost:3000').origin
  return {rules:{userAgent:'*',allow:'/',disallow:['/api/','/write','/notifications']},sitemap:site+'/sitemap.xml'}
}
