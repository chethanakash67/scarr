'use client'
import {memo,useEffect,useRef,useState} from 'react'
import {shuffled} from './prompts'

const each=3500,fade=180
/** A question behind the empty page. It is drawn over the text box and never becomes part of the text. */
export const Watermark=memo(function Watermark(){
  const [question,setQuestion]=useState('')
  const [leaving,setLeaving]=useState(false)
  const [paused,setPaused]=useState(false)
  const left=useRef<string[]>([]),shown=useRef('')
  useEffect(()=>{
    function next(){
      if(!left.current.length)left.current=shuffled(shown.current)
      shown.current=left.current.shift()!
      setQuestion(shown.current);setLeaving(false)
    }
    if(!shown.current)next()
    let timer:number|undefined
    const stop=()=>{clearTimeout(timer);timer=undefined;setLeaving(false)}
    const wait=()=>{
      timer=window.setTimeout(()=>{
        setLeaving(true)
        timer=window.setTimeout(()=>{next();wait()},fade)
      },each-fade)
    }
    // A page nobody is looking at needs no timer.
    const look=()=>{stop();if(!paused && !document.hidden)wait()}
    look()
    document.addEventListener('visibilitychange',look)
    return ()=>{stop();document.removeEventListener('visibilitychange',look)}
  },[paused])
  if(!question)return null
  return <>
    <span className="watermark" aria-hidden="true" data-leaving={leaving||undefined}>{question}</span>
    <button type="button" className="watermarkPause" aria-label={paused?'Resume changing questions':'Pause changing questions'} title={paused?'Resume questions':'Pause questions'}
      onClick={()=>setPaused(!paused)}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="currentColor"><path d={paused?'M5 3l8 5-8 5z':'M4 3h3v10H4zM9 3h3v10H9z'}/></svg></button>
  </>
})
