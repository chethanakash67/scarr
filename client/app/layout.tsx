import './styles.css'
import {Shell} from './shell'
import {policyMode} from './policy-mode'
import {viewer} from './read'
import {Unavailable} from './unavailable'
import {Intro,IntroStart} from './intro'
import {unstable_rethrow} from 'next/navigation'
import type {Viewport} from 'next'
import type {Profile} from './model'
const title='Scarr | Real Stories'
const description='Every scar has a story. Read and share real experiences in the words of the people who lived them.'
// The page shrinks when a phone's keyboard opens, so buttons stay above it. It may use the whole
// screen, and mobile.css keeps the content clear of notches.
export const viewport:Viewport={width:'device-width',initialScale:1,viewportFit:'cover',interactiveWidget:'resizes-content'}
export const metadata={
  // Share previews need the public address. It comes from the server's settings.
  metadataBase:new URL(process.env.CLIENT_ORIGIN||'http://localhost:3000'),
  title,description,applicationName:'Scarr',
  openGraph:{title,description,siteName:'Scarr',type:'website'},
  twitter:{card:'summary',title,description}
}
export default async function Layout({children}:{children:React.ReactNode}){
  let initial:Profile|null
  // Never show a signed-in member as a guest because the API is down.
  try{initial=await viewer()}
  catch(e){
    unstable_rethrow(e)
    return <html lang="en"><body><Unavailable/></body></html>
  }
  return <html lang="en" suppressHydrationWarning><body><IntroStart/><Shell initial={initial} policies={policyMode()!=='off'}>{children}</Shell><Intro/></body></html>
}
