import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { entrypointErrors } from './verify-agent-entrypoints.mjs'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-entrypoints-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'packages'))
  writeFileSync(join(dir, 'AGENTS.md'), '# Work locally\n')
  writeFileSync(join(dir, 'packages', 'AGENTS.md'), '# Package conventions\n')
  symlinkSync('AGENTS.md', join(dir, 'CLAUDE.md'))
  symlinkSync('AGENTS.md', join(dir, 'packages', 'CLAUDE.md'))
  return dir
}

test('accepts task-specific navigation and aliases instead of copied instructions', t => {
  const dir = fixture(t)
  assert.deepEqual(entrypointErrors(dir), [])
})

test('counts bytes rather than characters, and refuses global skill paths', t => {
  const dir = fixture(t)
  writeFileSync(join(dir, 'AGENTS.md'), 'é'.repeat(1300) + '\n[Skill](./.agents/skills/example/SKILL.md)\n')
  assert.equal(entrypointErrors(dir).length, 2)
})

test('does not accept copied, missing or redirected compatibility files', t => {
  const dir = fixture(t)
  rmSync(join(dir, 'CLAUDE.md'))
  writeFileSync(join(dir, 'CLAUDE.md'), '# Work locally\n')
  rmSync(join(dir, 'packages', 'CLAUDE.md'))
  assert.equal(entrypointErrors(dir).length, 2)
  symlinkSync('../AGENTS.md', join(dir, 'packages', 'CLAUDE.md'))
  assert.equal(entrypointErrors(dir).length, 2)
})
