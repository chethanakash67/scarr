'use client'
import {useEffect,useId,useRef,useState} from 'react'
import {Icon} from './shell'

export type MenuItem={label:string,onSelect:()=>void,danger?:boolean,disabled?:boolean}
/** The three dots. Arrow keys move through it, Escape and a click elsewhere close it. */
export function Menu({label,items}:{label:string,items:(MenuItem|false|null|undefined)[]}){
  const [open,setOpen]=useState(false)
  const root=useRef<HTMLDivElement>(null)
  const id=useId()
  const list=items.filter(item=>!!item)
  const options=()=>[...root.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)')??[]]
  useEffect(()=>{
    if(!open)return
    options()[0]?.focus()
    const away=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false)}
    document.addEventListener('pointerdown',away)
    return ()=>document.removeEventListener('pointerdown',away)
  },[open])
  if(!list.length)return null
  function shut(){setOpen(false);root.current?.querySelector('button')?.focus()}
  return <div className="menu" ref={root}
    onBlur={e=>{if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))setOpen(false)}}
    onKeyDown={e=>{
      if(!open)return
      if(e.key==='Escape'){e.stopPropagation();e.preventDefault();shut();return}
      const all=options(),at=all.indexOf(document.activeElement as HTMLButtonElement)
      const to={ArrowDown:(at+1)%all.length,ArrowUp:(at-1+all.length)%all.length,Home:0,End:all.length-1}[e.key]
      if(to!==undefined){e.preventDefault();all[to]?.focus()}
    }}>
    <button type="button" className="menuOpen" aria-label={label} title="More" aria-haspopup="menu" aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(!open)}><Icon name="more"/></button>
    {open && <div role="menu" id={id} aria-label={label}>{list.map(item=>
      <button key={item.label} type="button" role="menuitem" tabIndex={-1} disabled={item.disabled} className={item.danger?'danger':undefined}
        onClick={()=>{shut();item.onSelect()}}>{item.label}</button>)}</div>}
  </div>
}
