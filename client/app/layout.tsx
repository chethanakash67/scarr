import './styles.css'
import {Shell} from './shell'
import {policyMode} from './policy-mode'
import {viewer} from './read'
import {Intro,IntroStart} from './intro'
import {Measure} from './measure'
import {about,site} from './site'
import type {Metadata,Viewport} from 'next'
// The page shrinks when a phone's keyboard opens, so buttons stay above it. It may use the whole
// screen, and mobile.css keeps the content clear of notches.
export const viewport:Viewport={width:'device-width',initialScale:1,viewportFit:'cover',interactiveWidget:'resizes-content'}
// What a page gets when it says nothing about itself, such as an error. It is never listed.
// Share previews need the public address. It comes from the server's settings.
export const generateMetadata=():Metadata=>({metadataBase:new URL(site()),applicationName:'Scarr',
  ...about({title:'Scarr',description:'Every scar has a story. Read and share real experiences in the words of the people who lived them.'}),
  // Proves to Google that this site is yours, if you didn't prove it through your domain.
  ...(process.env.GOOGLE_SITE_VERIFICATION?{verification:{google:process.env.GOOGLE_SITE_VERIFICATION}}:{})})
export default async function Layout({children}:{children:React.ReactNode}){
  // Never show a signed-in member as a guest because the API is down. global-error.tsx takes over.
  const initial=await viewer()
  return <html lang="en" suppressHydrationWarning><body><IntroStart/><Shell initial={initial} policies={policyMode()!=='off'}>{children}</Shell><Intro/>{process.env.SCARR_MEASURE==='on' && <Measure/>}</body></html>
}
