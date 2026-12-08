import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, assertNoAmbientContext } from './scout-context-boundary.mjs'

test('rejects typed context from automatic discovery, not legitimate literal task text', () => {
  assert.doesNotThrow(()=>assertNoAmbientContext([{content:'text containing agent-instructions'}]))
  for (const kind of ['agent-instructions','skill-catalog','skill-content','skill-invocation']) {
    assert.throws(()=>assertNoAmbientContext([{source:{kind}}]),/non-fixture/)
  }
})
test('fails closed before requests when workspace guidance is already in session history', async () => {
  const hooks={}
  apply({on(name,fn){hooks[name]=fn}})
  await assert.rejects(hooks['agent/request']({agent:{session:{
    snapshotEvents:()=>[{type:'user/message',data:{source:{kind:'agent-instructions'}}}]
  }}},async()=>({})),/non-fixture/)
})
test('rejects discovered guidance added by an inner pre-step handler', async () => {
  const hooks={}
  apply({on(name,fn){hooks[name]=fn}})
  await assert.rejects(hooks['agent/pre-step']({messages:[]},async()=>({
    kind:'proceed',messages:[{source:{kind:'skill-catalog'}}]
  })),/non-fixture/)
})
