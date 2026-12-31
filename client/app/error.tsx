'use client'
import {useEffect} from 'react'
import {failed} from './measure'
export default function ErrorPage({retry}:{retry:()=>void}){
  useEffect(failed,[])
  return <p>couldn’t load this page. <button onClick={()=>retry()}>try again</button></p>
}
