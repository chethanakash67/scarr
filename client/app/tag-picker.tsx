'use client'
import {useId,useRef,useState} from 'react'
import {cleanTags,tagNames,topics} from './tags'

/** A topic, then one detail that goes with it. Hovering over a chosen tag shows a cross that removes it. */
export function TagPicker({value,onChange,disabled}:{value:string[],onChange:(tags:string[])=>void,disabled?:boolean}){
  const [open,setOpen]=useState(false)
  const root=useRef<HTMLFieldSetElement>(null)
  const list=useId()
  const [topic,detail]=value
  // The control just used may be gone, so keyboard users continue from the nearest one.
  const focus=(selector:string)=>requestAnimationFrame(()=>[...root.current?.querySelectorAll<HTMLElement>(selector)??[]].at(-1)?.focus())
  // A detail goes with its topic, so it stays only if the new topic offers it too.
  const pickTopic=(tag:string)=>onChange(tag===topic?[]:cleanTags([tag,detail]))
  function pickDetail(tag:string){
    if(tag===detail){onChange([topic]);return}
    onChange([topic,tag]);setOpen(false);focus('.chosenTag')
  }
  return <fieldset className="tagPicker" ref={root} disabled={disabled}>
    <legend>Tags <small>optional, one topic and one detail</small></legend>
    <div className="tagRow">
      {value.map(tag=><button key={tag} type="button" className="chosenTag" aria-label={'Remove '+tagNames[tag]+' tag'} onClick={()=>{onChange(tag===topic?[]:[topic]);focus('.addTag')}}>
        <span>{tagNames[tag]}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg></button>)}
      <button type="button" className="addTag" aria-expanded={open} aria-controls={list} onClick={()=>setOpen(!open)}>{open?'Done':detail?'Change':'+ Add tag'}</button>
    </div>
    {open && <div className="tagChoices" id={list}>
      <div role="group" aria-label="Topic"><b>Topic</b>
        <div className="tagRow">{Object.keys(topics).map(key=>
          <button key={key} type="button" aria-pressed={key===topic} onClick={()=>pickTopic(key)}>{tagNames[key]}</button>)}</div></div>
      <div role="group" aria-label="Detail"><b>Detail</b>
        {topic?<div className="tagRow">{topics[topic].map(key=>
          <button key={key} type="button" aria-pressed={key===detail} onClick={()=>pickDetail(key)}>{tagNames[key]}</button>)}</div>:
          <small>Choose a topic first, and the details that go with it appear here.</small>}</div>
    </div>}
  </fieldset>
}
