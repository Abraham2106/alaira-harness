import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { check, isMaintainedText, validEnding } from './verify-agent-text-eof.mjs'

test('recognizes one LF, including an empty logical line, but not CRLF, missing or duplicate EOF', () => {
  for (const x of ['a\n','\n','á\n']) assert.ok(validEnding(Buffer.from(x)), JSON.stringify(x))
  for (const x of ['','a','a\r\n','a\n\n','a\n\r\n']) assert.ok(!validEnding(Buffer.from(x)), JSON.stringify(x))
})

test('scopes maintained instruction surfaces, not archival and shipped fixtures', () => {
  for (const x of ['AGENTS.md','alaira/AGENTS.md','.cursor/rules/local.mdc','.agents/skills/sample/SKILL.md','docs/architecture.md']) assert.ok(isMaintainedText(x), x)
  for (const x of ['alaira/archivo/AGENTS.md','alaira/evidencias/AGENTS.md','.agents/notes/archived/AGENTS.md','snapshots/AGENTS.md','vendor/AGENTS.md','packages/x/fixtures/AGENTS.md','packages/x/skills/live/SKILL.md']) assert.ok(!isMaintainedText(x), x)
})

test('compares committed blobs, ignores unchanged legacy text and symlink aliases', t => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-eof-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', args, { cwd: dir }).toString().trim()
  git('init','-qb','evaluation')
  git('config','user.name','test'); git('config','user.email','test@example.invalid')
  mkdirSync(join(dir,'docs'))
  writeFileSync(join(dir,'docs','legacy.md'),'legacy')
  git('add','.'); git('commit','-qm','fixture base')
  const base = git('rev-parse','HEAD')
  symlinkSync('AGENTS.md',join(dir,'CLAUDE.md'))
  writeFileSync(join(dir,'AGENTS.md'),'wrong\n\n')
  writeFileSync(join(dir,'docs','new [draft].md'),'wrong')
  git('add','.'); git('commit','-qm','invalid')
  assert.deepEqual(check(dir,base,'HEAD'),['AGENTS.md','docs/new [draft].md'])
  writeFileSync(join(dir,'AGENTS.md'),'correct\n')
  writeFileSync(join(dir,'docs','new [draft].md'),'correct\n')
  git('add','.');git('commit','-qm','valid')
  assert.deepEqual(check(dir,base,'HEAD'),[])
})
