import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const version=require('next/package.json').version
const docs=join(dirname(require.resolve('next/package.json')),'dist','docs')
console.log('Next.js',version,docs)
if(!version.startsWith('16.')) throw Error('Review framework changes before upgrading beyond Next 16.')
if(!existsSync(docs)){
  console.warn('Bundled documentation unavailable. Check https://nextjs.org/docs/app for this version.')
  process.exit(0)
}
const files=readdirSync(docs,{recursive:true}).filter(f=>/(?:01-)?app[/\\]/.test(f))
for(const guide of ['layouts-and-pages','server-and-client-components','cookies']){
  const doc=files.find(f=>f.endsWith(guide+'.mdx')||f.endsWith(guide+'.md'))
  if(!doc){console.warn('Check the installed docs for',guide);continue}
  const text=readFileSync(join(docs,doc),'utf8')
  console.log(doc, text.split('\n').filter(s=>/^## |await params|await cookies\(\)/.test(s)).slice(0,8).join('\n'))
}
