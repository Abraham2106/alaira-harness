import assert from 'node:assert/strict'
import {test} from 'node:test'
import {FixtureIndex} from '../eficiencia/egress/provenance.ts'
import {presentGlobWithoutSpill} from './glob-presentation.mjs'
const fixtures = new FixtureIndex({'src/a.ts':'a','src/b.ts':'b','other/c.ts':'c'},true)
const path = line => fixtures.classify(line)==='path'
const raw = 'src/a.ts\nsrc/b.ts\n\n(Showing 2 of 3 paths. Full sorted result stored at: C:\\work\\private\\glob.txt. Use a retrieval hint.)'
test('glob spill leaks a host locator in the stock result; correction keeps the authorized paths',()=>{
  assert.equal(fixtures.foreignLines(raw).length,1)
  const out=presentGlobWithoutSpill(raw,path)
  assert.equal(out,'src/a.ts\nsrc/b.ts\n\n(More paths omitted; narrow pattern or path to see more.)')
  assert.equal(out.includes('C:\\work'),false)
  assert.deepEqual(fixtures.foreignLines(out.split('\n\n')[0]),[])
})
test('unknown result, foreign paths, or invalid counts cannot be rewritten into an allowed result',()=>{
  for(const input of [
    raw.replace('src/a.ts','C:\\work\\outside.txt'),
    raw.replace('2 of 3','2 of 2'),
    raw+'\nPrivate trailing text',
    'src/a.ts\nsrc/b.ts',
  ]) assert.equal(presentGlobWithoutSpill(input,path),input)
})