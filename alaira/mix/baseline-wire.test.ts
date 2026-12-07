import assert from 'node:assert/strict'
import {test} from 'node:test'
import {BASELINE_MODEL, projectBaseline, READONLY_PROMPT} from './baseline-wire.ts'
const approved='Read the synthetic workspace.'
const shape=(messages,tools=['glob','grep','read'])=>JSON.stringify({model:BASELINE_MODEL,max_tokens:4096,
  tools:tools.map(name=>({function:{name,description:'private tool description'}})),
  provider:{foo:'private metadata'},messages})
test('the approved baseline payload omits every ambient and optional request field',()=>{
  const raw=shape([{role:'system',content:'private system'},
    {role:'user',content:'<system-reminder>\nThe following workspace instructions may be relevant: private repo'},
    {role:'user',content:'<system-reminder>\nA skill is a reusable set of task-specific instructions\n<available_skills>\nprivate skill'},
    {role:'user',content:approved}])
  const out=projectBaseline(raw,approved,4096)
  assert.equal(out.includes('private'),false)
  assert.deepEqual(JSON.parse(out).messages,[{role:'system',content:READONLY_PROMPT},{role:'user',content:approved}])
})
test('unknown user data, additional tools, and unbound results never reach the provider',()=>{
  for (const raw of [shape([{role:'user',content:approved},{role:'user',content:'foreign'}]),
    shape([{role:'user',content:approved},{role:'tool',tool_call_id:'not-existing',content:'foreign'}]),
    shape([{role:'user',content:approved}],['glob','grep','read','web_fetch'])])
    assert.throws(()=>projectBaseline(raw,approved,4096))
})


test('measurement mode strips both SDK-generated output-cap fields without expanding scope',()=>{
 const request=JSON.parse(shape([{role:'user',content:approved}]))
 request.max_completion_tokens=8192
 const projected=JSON.parse(projectBaseline(JSON.stringify(request),approved,null))
 assert.equal(Object.hasOwn(projected,'max_tokens'),false)
 assert.equal(Object.hasOwn(projected,'max_completion_tokens'),false)
 assert.equal(projected.stream_options.include_usage,true)
 assert.deepEqual(projected.messages,[{role:'system',content:READONLY_PROMPT},{role:'user',content:approved}])
 request.messages.push({role:'user',content:'foreign'})
 assert.throws(()=>projectBaseline(JSON.stringify(request),approved,null),/unknown user/)
})
