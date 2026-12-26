'use client'
import {useId,useState} from 'react'
import {pasted,pasteShortcut} from './write/typing'

/** A field for a member's own words. Pasting is off, and an example shows what fits. */
export function TypedField({label,name,initial,max,rows,example}:{label:string,name:string,initial:string,max:number,rows?:number,example:string}){
  const [value,setValue]=useState(initial)
  const [refused,setRefused]=useState(false)
  const id=useId()
  function refuse(e:{preventDefault():void}){e.preventDefault();setRefused(true)}
  const props={
    name,value,maxLength:max,autoComplete:'off','aria-describedby':id,onPaste:refuse,onDrop:refuse,
    onDragOver:(e:React.DragEvent)=>e.preventDefault(),
    onKeyDown:(e:React.KeyboardEvent)=>{if(pasteShortcut(e))refuse(e)},
    onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
      if(pasted(value,e.target.value,(e.nativeEvent as InputEvent).inputType)){refuse(e);return}
      setRefused(false);setValue(e.target.value)
    }
  }
  return <div className="typedField">
    <label>{label}{rows?<textarea {...props} rows={rows}/>:<input {...props}/>}</label>
    <small id={id}>Example: {example}</small>
    {refused && <small role="status" className="refused">Pasting is off here. Type it in your own words.</small>}
  </div>
}
