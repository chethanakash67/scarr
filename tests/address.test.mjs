import {test} from 'node:test'
import assert from 'node:assert/strict'
import {visitorAddress} from '../client/address.mjs'

test('the visitor address comes only from the header the host controls',()=>{
  const req=headers=>({headers,socket:{remoteAddress:'10.0.0.9'}})
  assert.equal(visitorAddress(req({'x-real-ip':'203.0.113.7'}),undefined),'10.0.0.9')
  assert.equal(visitorAddress(req({'x-real-ip':' 203.0.113.7 ','x-forwarded-for':'1.2.3.4'}),'x-real-ip'),'203.0.113.7')
  assert.equal(visitorAddress(req({'x-real-ip':'2001:db8::1'}),'x-real-ip'),'2001:db8::1')
  for(const bad of [undefined,'','nonsense','1.2.3.4, 5.6.7.8'])
    assert.equal(visitorAddress(req({'x-real-ip':bad}),'x-real-ip'),'10.0.0.9')
})
