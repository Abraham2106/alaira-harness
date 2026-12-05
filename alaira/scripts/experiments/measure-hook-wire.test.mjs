import assert from 'node:assert/strict'
import test from 'node:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { compareProcesses, runWireDecision } from './measure-hook-wire.mjs'

test('C and Python retain parity through identical cold process input', () => {
  const r = compareProcesses(5)
  assert.equal(r.parityCases, 12)
  assert.equal(r.hookMeasured, false)
  assert.equal(r.compilerTimed, false)
  for (const result of Object.values(r.milliseconds)) {
    assert.equal(result.count, 5)
    assert.ok(result.p95 >= result.p50)
  }
})


test('wire runner never accepts partial allow on process failure', () => {
  assert.throws(() => runWireDecision(process.execPath, [
    '-e', 'require("node:fs").writeSync(1, "allow\\n"); process.exit(7)',
  ], ''), { code: 'NONZERO_EXIT' })
  assert.throws(() => runWireDecision(join(tmpdir(), 'no-such-hook-' + process.pid), [], ''),
    { code: 'ENOENT' })
})

test('wire runner aborts on timeout and does not accept output from a timed-out process', () => {
  assert.throws(() => runWireDecision(process.execPath, [
    '-e', 'require("node:fs").writeSync(1, "allow\\n"); setInterval(() => {}, 1000)',
  ], '', 150), { code: 'ETIMEDOUT' })
})

test('wire runner requires exactly one decision line on clean exit', () => {
  const script = output => ['-e', 'process.stdout.write(' + JSON.stringify(output) + ')']
  assert.equal(runWireDecision(process.execPath, script('deny\r\n'), ''), 'deny')
  for (const output of ['', 'allow', 'allow\n\n', 'allow\ndeny\n', ' allow\n']) {
    assert.throws(() => runWireDecision(process.execPath, script(output), ''), /Invalid fixture/)
  }
})
