'use client'
import {useId,useRef,useState} from 'react'
import {maxTags,tagGroups,tagNames} from './tags'

/** Round tags for a post. Hovering over a chosen one shows a cross, and choosing it removes it. */
export function TagPicker({value,onChange,disabled}:{value:string[],onChange:(tags:string[])=>void,disabled?:boolean}){
  const [open,setOpen]=useState(false)
  const root=useRef<HTMLFieldSetElement>(null)
  const list=useId()
  const full=value.length>=maxTags
  // The control just used may be gone, so keyboard users continue from the nearest one.
  const focus=(selector:string)=>requestAnimationFrame(()=>[...root.current?.querySelectorAll<HTMLElement>(selector)??[]].at(-1)?.focus())
  function toggle(tag:string){
    if(value.includes(tag)){onChange(value.filter(t=>t!==tag));return}
    if(full)return
    const next=[...value,tag]
    onChange(next)
    if(next.length===maxTags){setOpen(false);focus('.chosenTag')}
  }
  return <fieldset className="tagPicker" ref={root} disabled={disabled}>
    <legend>Tags <small>optional, up to {maxTags}</small></legend>
    <div className="tagRow">
      {value.map(tag=><button key={tag} type="button" className="chosenTag" aria-label={'Remove '+tagNames[tag]+' tag'} onClick={()=>{toggle(tag);focus('.addTag')}}>
        <span>{tagNames[tag]}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg></button>)}
      {!full && <button type="button" className="addTag" aria-expanded={open} aria-controls={list} onClick={()=>setOpen(!open)}>{open?'Done':'+ Add tag'}</button>}
      <small role="status">{value.length} of {maxTags}</small>
    </div>
    {open && !full && <div className="tagChoices" id={list}>
      {Object.entries(tagGroups).map(([group,tags])=><div key={group} role="group" aria-label={group}><b>{group}</b>
        <div className="tagRow">{Object.entries(tags).map(([key,name])=>
          <button key={key} type="button" aria-pressed={value.includes(key)} onClick={()=>toggle(key)}>{name}</button>)}</div></div>)}
    </div>}
  </fieldset>
}
