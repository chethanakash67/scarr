// Keep in step with server/src/kinds.ts. tests/tags.test.mjs compares them.
export const kinds:Record<string,string>={
  failure:'Failure',achievement:'Achievement',experiment:'Experiment',
  realisation:'Realisation',unexpected:'Unexpected',memory:'Memory'
}
export const kindOf=(value:unknown)=>typeof value==='string' && Object.hasOwn(kinds,value)?value:null
