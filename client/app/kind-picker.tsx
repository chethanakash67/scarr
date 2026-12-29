'use client'
import {kinds} from './kinds'

/** One optional word for what the experience was. Choosing it again takes it off. */
export function KindPicker({value,onChange,disabled}:{value:string|null,onChange:(kind:string|null)=>void,disabled?:boolean}){
  return <fieldset className="tagPicker kindPicker" disabled={disabled}>
    <legend>What was it? <small>optional</small></legend>
    <div className="tagRow">{Object.entries(kinds).map(([key,name])=>
      <button key={key} type="button" aria-pressed={key===value} onClick={()=>onChange(key===value?null:key)}>{name}</button>)}</div>
  </fieldset>
}
