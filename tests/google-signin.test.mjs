import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createGooglePage} from '../client/app/google-signin.ts'

test('one Google setup survives Strict Mode, mode changes and dialog remounts',async()=>{
  const page=createGooglePage()
  let loads=0,initializations=0,deliver
  const load=async()=>({client_id:'client',nonce:'session-'+(++loads),email_ready:false})
  const service={initialize(config){
    initializations++
    assert.equal(config.nonce,'session-1')
    deliver=config.callback
  }}
  const [first,repeat]=await Promise.all([page.options(load),page.options(load)])
  assert.equal(first,repeat)
  const seen=[]
  const close=page.attach(service,first,()=>seen.push('stale dialog'))
  close()
  deliver({credential:'late'})
  const next=page.attach(service,repeat,token=>seen.push(token))
  close()
  deliver({credential:'login'})
  next()
  const latest=await page.options(load)
  page.attach(service,latest,token=>seen.push(token))
  deliver({credential:'signup'})
  page.invalidate()
  deliver({credential:'reused'})
  assert.equal(page.remaining(),0)
  assert.throws(()=>page.attach(service,latest,()=>{}))
  assert.equal(loads,1)
  assert.equal(initializations,1)
  assert.deepEqual(seen,['login','signup'])
})

test('a failed options request can be retried and an expired challenge cannot be reused',async t=>{
  const page=createGooglePage()
  await assert.rejects(page.options(async()=>{throw Error('offline')}))
  const options=await page.options(async()=>({client_id:'client',nonce:'test',email_ready:true}))
  const now=Date.now()
  t.mock.method(Date,'now',()=>now+601000)
  assert.equal(page.remaining(),0)
  assert.throws(()=>page.attach({},options,()=>{}),/fresh page/)
})
