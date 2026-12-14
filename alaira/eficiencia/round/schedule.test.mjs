import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('schedule waits between transient windows only and preserves the exhausted exit status',
  { skip: process.platform === 'win32' }, t => {
    const root = mkdtempSync(join(tmpdir(), 'alaira-schedule-'))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const dir = join(root, 'alaira', 'eficiencia')
    mkdirSync(dir, { recursive: true })
    const script = join(dir, 'schedule.sh')
    copyFileSync(new URL('../schedule.sh', import.meta.url), script)
    writeFileSync(join(dir, 'run-window.sh'), 'echo attempt\nexit 74\n')
    writeFileSync(join(root, 'sleep'), '#!/bin/sh\necho "$1" >> waits\n', { mode: 0o700 })
    const result = spawnSync('sh', [script, 'fixture'], {
      env: { PATH: root + ':' + process.env.PATH, NOW: '1' }, timeout: 5000,
    })
    assert.equal(result.status, 3)
    const log = readFileSync(join(root, '.runtime/efficiency/fixture.schedule.log'), 'utf8')
    assert.equal(log.match(/^attempt$/gm)?.length, 7)
    assert.equal(readFileSync(join(root, 'waits'), 'utf8'), '900\n'.repeat(6))
  })
