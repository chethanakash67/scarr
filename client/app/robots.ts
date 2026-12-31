import type {MetadataRoute} from 'next'
import {address} from './site'
// Made for each request, because the public address comes from the server's settings.
export const dynamic='force-dynamic'
/** Only the API is closed. Pages that should not be listed say so themselves, and a search engine has
 * to be able to open them to read that. */
export default function robots():MetadataRoute.Robots{
  return {rules:{userAgent:'*',allow:'/',disallow:'/api/'},sitemap:address('/sitemap.xml')}
}
