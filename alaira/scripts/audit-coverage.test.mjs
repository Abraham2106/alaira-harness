import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

test('merge V8 runs without losing calls or hiding incomplete process reports', t => {
  const dir = mkdtempSync(join(tmpdir(), 'audit-coverage-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const url = pathToFileURL('alaira-core/src/launcher/history.ts').href
  const fn = (startOffset, count) => ({ functionName: 'sameName', ranges: [{ startOffset, endOffset: startOffset + 4, count }] })
  for (const n of [0, 1]) {
    writeFileSync(join(dir, 'coverage-' + n + '.json'), JSON.stringify({
      result: [{ url, functions: [fn(0, n), fn(10, 0)] }, { url: 'node:fs', functions: [] }],
    }))
  }
  writeFileSync(join(dir, 'coverage-interrupted.json'), '')
  const report = JSON.parse(execFileSync(process.execPath, ['alaira/scripts/audit-coverage.mjs', dir], { encoding: 'utf8' }))
  assert.equal(report.incomplete, 1)
  assert.equal(report.reports, 2)
  assert.deepEqual(report.results.filter(row => row.loaded), [{
    file: 'launcher/history.ts', loaded: true, named: 2,
    unseen: [{ functionName: 'sameName', startOffset: 10, called: false }],
  }])
})
