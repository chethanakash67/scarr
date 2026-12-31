import Link from 'next/link'
import {Counted} from '../counted'
import {Trail} from '../facts'
import {how} from '../how'
import {policies} from '../policy-list'
import {policyMode} from '../policy-mode'
import {about} from '../site'

export const generateMetadata=()=>about({title:'How Scarr works | Scarr',
  description:'How to write a story on Scarr, post anonymously, edit it afterwards, and who can read it. What is recorded while you type or speak, and what is not.',path:'/how-it-works'})
export default function Page(){
  return <article className="policy">
    <Trail steps={[['Home','/'],['How Scarr works']]}/>
    <h1>How Scarr works</h1>
    <p className="policyIntro">Reading, writing and staying anonymous, in plain words.</p>
    <details className="contents"><summary>On this page</summary><ol>{how.map(s=><li key={s.id}><a href={'#'+s.id}>{s.title}</a></li>)}</ol></details>
    {how.map(s=><section key={s.id} aria-labelledby={s.id}><h2 id={s.id}>{s.title}</h2>{s.short && <p>{s.short}</p>}{s.more}</section>)}
    <p className="readOn"><Link href="/stories">Browse all stories</Link>{policyMode()==='approved' && policies.map(([href,name])=><Link key={href} href={href}>{name}</Link>)}</p>
    <Counted page="guide"/>
  </article>
}
