'use client'
import dynamic from 'next/dynamic'
import type {ComponentType} from 'react'
import {Modal} from './shell'

function Outdated({close}:{close:()=>void}){
  return <Modal title="Couldn’t open this" close={close}><p>Scarr may have been updated since you opened this page, or your connection was lost.</p>
    <button className="primary" onClick={()=>location.reload()}>Reload the page</button></Modal>
}
/** For dialogs that most visitors never open. Their code is fetched when they are. */
export const lazily=<P extends {close:()=>void}>(load:()=>Promise<ComponentType<P>>)=>
  dynamic<P>(()=>load().catch(()=>Outdated as ComponentType<P>),{ssr:false})
