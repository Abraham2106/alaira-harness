import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const entry = fileURLToPath(new URL('../alaira/fase1.mjs', import.meta.url))
test('phase-one help works before startup, with no runtime or credentials', t => {
  const home = mkdtempSync(join(tmpdir(), 'alaira-help-fixture-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const isolated = { env: { ALAIRA_ROOT: home, HOME: home, PATH: process.env.PATH }, cwd: home, encoding: 'utf8' }
  const help = spawnSync(process.execPath, [entry, '--help'], isolated)
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /<validate\|run\|report>/u)
  assert.match(help.stdout, /run --probe.*sin clave/u)
  assert.match(help.stdout, /--run-id ID/u)
  assert.equal(existsSync(join(home, '.runtime')), false)
  const invalid = spawnSync(process.execPath, [entry, 'unsupported'], isolated)
  assert.equal(invalid.status, 1)
  assert.match(invalid.stderr, /<validate\|run\|report>/u)
})
