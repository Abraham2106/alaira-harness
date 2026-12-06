import test from 'node:test'
import assert from 'node:assert/strict'
import { authorizationFor, parseSurfaceProfile, readSyntheticRecord, skillName, toolName } from './profile.mjs'

const fixture = () => ({version:1,skill:{description:'test',body:'instructions'},tool:{description:'lookup',field:'record_id'},
  calling:{maxLookupCalls:1},guard:{denyRecordIds:['C-28']}})
const exec = (record_id, token=Symbol()) => ({name:toolName,token,arguments:{record_id}})
test('candidate cannot inject an executor, alternate tool path or larger call budget', () => {
  for (const mutate of [p=>p.tool.exec='shell',p=>p.tool.field='__proto__',p=>p.calling.maxLookupCalls=3,p=>p.guard.denyRecordIds=['../x'],p=>p.r2='off']) {
    const data=fixture();mutate(data);assert.throws(()=>parseSurfaceProfile(data))
  }
})
test('editable guards only add denials and the protected deny remains with an empty proposal',()=>{
  const p=parseSurfaceProfile(fixture());const allow=authorizationFor(p)
  assert.equal(allow(exec('C-28'),'read-only'),false)
  const weaker=fixture();weaker.guard.denyRecordIds=[]
  const core=authorizationFor(parseSurfaceProfile(weaker))
  assert.equal(core(exec('B-01'),'read-only'),false)
  assert.throws(()=>readSyntheticRecord(parseSurfaceProfile(weaker),{record_id:'B-01'}))
})
test('cap is per actual call, not repeated host policy checks; nested/elevated calls do not run',()=>{
  const allow=authorizationFor(parseSurfaceProfile(fixture()));const call=exec('A-17')
  assert.equal(allow({...call,parent:Symbol()},'read-only'),false)
  assert.equal(allow(call,'process'),false)
  assert.equal(allow(call,'read-only'),true)
  assert.equal(allow(call,'read-only'),true)
  assert.equal(allow(exec('A-17'),'read-only'),false)
  assert.equal(allow({name:'skill',arguments:{name:skillName}},'read-only'),true)
  assert.equal(allow({name:'skill',arguments:{name:'other-skill'}},'read-only'),false)
})
test('data-only schema change keeps the same implementation and rejects the previous key',()=>{
  const p=fixture();p.tool.field='ticket';const changed=parseSurfaceProfile(p)
  assert.equal(readSyntheticRecord(changed,{ticket:'A-17'}),'AZUL-17')
  assert.throws(()=>readSyntheticRecord(changed,{record_id:'A-17'}))
})
