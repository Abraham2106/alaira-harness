import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { withoutOutputCap, openUsageLedger } from './measure-only.mjs'

test('wire removes only the two output limit aliases', () => {
  assert.deepEqual(JSON.parse(withoutOutputCap(JSON.stringify({model:'tinsel', max_tokens:100, max_completion_tokens:200, temperature:0, messages:[]}))), {model:'tinsel', temperature:0, messages:[]})
})

test('measure-only usage survives reopen and preserves unknown charges', () => {
  const dir = mkdtempSync(join(tmpdir(),'alaira-measure-test-'))
  try {
    const file = join(dir,'usage.jsonl')
    const ledger = openUsageLedger(file,'frozen')
    ledger.dispatch()(252000)
    ledger.dispatch()(undefined,429)
    ledger.dispatch()(undefined,502)
    assert.deepEqual(openUsageLedger(file,'frozen').snapshot(), {calls:3,total:252000,settled:2,unknown:1})
    assert.throws(() => openUsageLedger(file,'other'), /identity/)
  } finally { rmSync(dir, {recursive:true,force:true}) }
})
