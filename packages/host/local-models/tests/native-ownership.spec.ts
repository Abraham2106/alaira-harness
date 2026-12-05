import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { NativeModelOwnership } from '../src/native-ownership.ts'

const owners: NativeModelOwnership[] = []
const roots: string[] = []
async function storage() { const root = await mkdtemp(join(tmpdir(), 'alaira-native-owner-')); roots.push(root); return join(root, 'ownership.sqlite') }
function open(path: string) { const owner = new NativeModelOwnership(path); owners.push(owner); return owner }
afterEach(async () => {
  for (const owner of owners.splice(0)) owner.close()
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

it('keeps SQLite unopened when no native ownership is requested', async () => {
  const path = await storage()
  const module = new URL('../src/native-ownership.ts', import.meta.url).href
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL/i.test(name)))
  delete env.NODE_OPTIONS
  delete env.NODE_NO_WARNINGS
  const run = spawnSync(process.execPath, ['--import', 'tsx/esm', '--input-type=module', '--eval', `
    const { NativeModelOwnership } = await import(process.argv[1])
    new NativeModelOwnership(process.argv[2]).close()
  `, module, path], { env, encoding: 'utf8', timeout: 12000, windowsHide: true })
  expect(run.error).toBeUndefined()
  expect(run.status, run.stderr).toBe(0)
  expect(run.stderr).not.toMatch(/ExperimentalWarning: SQLite/u)
  await expect(access(path)).rejects.toMatchObject({ code: 'ENOENT' })
}, 15000)

it('excludes another boot until native cleanup releases the exact claim and increments epoch', async () => {
  const path = await storage(), first = open(path), second = open(path)
  const claim = first.claim()
  expect(() => second.claim()).toThrow('Another Harness boot')
  first.assert(claim)
  expect(() => second.release(claim)).toThrow('Stale native ownership')
  first.release(claim)
  const next = second.claim()
  expect(next.epoch).toBe(claim.epoch + 1)
  expect(() => first.assert(claim)).toThrow('Stale native ownership')
  expect(() => first.release(claim)).toThrow('Stale native ownership')
  second.release(next)
})

it('retains exclusion for both slots and rolls back a third admission', async () => {
  const path = await storage(), owner = open(path), other = open(path)
  const first = owner.claim(), second = owner.claim()
  expect(second.epoch).toBe(first.epoch)
  expect(() => owner.claim()).toThrow('slot bound')
  owner.release(first)
  expect(() => other.claim()).toThrow('Another Harness boot')
  owner.assert(second)
  owner.release(second)
  const next = other.claim()
  other.release(next)
})

it('quarantines uncertain cleanup and permits only the exact owner to complete cleanup', async () => {
  const path = await storage(), owner = open(path), other = open(path)
  const claim = owner.claim()
  owner.quarantine(claim)
  expect(() => owner.assert(claim)).toThrow('quarantined')
  expect(() => owner.claim()).toThrow('cleanup is unconfirmed')
  expect(() => other.claim()).toThrow('cleanup is unconfirmed')
  owner.release(claim)
  const next = other.claim()
  other.release(next)
})

it('never frees an abandoned claim on close or reopen', async () => {
  const path = await storage(), first = open(path)
  first.claim()
  first.close()
  const replacement = open(path)
  expect(() => replacement.claim()).toThrow('cleanup is unconfirmed')
  expect(() => first.claim()).toThrow('closed')
})

it.each([
  "CREATE TABLE private_data(value TEXT); INSERT INTO private_data VALUES('preserve')",
  "CREATE VIEW private_data AS SELECT 'preserve' AS value",
])('refuses foreign schema without claiming or rewriting its data: %s', async (schema) => {
  const path = await storage(), db = new DatabaseSync(path)
  db.exec(schema)
  db.close()
  expect(() => open(path).claim()).toThrow('another database')
  const retained = new DatabaseSync(path)
  try { expect(retained.prepare('SELECT value FROM private_data').get()?.value).toBe('preserve') }
  finally { retained.close() }
})

it('admits only one independent process before the winner confirms release', async () => {
  const path = await storage()
  const fixture = fileURLToPath(new URL('./fixtures/native-owner.mjs', import.meta.url))
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL/i.test(name)))
  const children = [0, 1].map(() => {
    const child = spawn(process.execPath, ['--import', 'tsx/esm', fixture, path], { windowsHide: true, env, stdio: ['pipe', 'pipe', 'pipe'] })
    const deadline = setTimeout(() => { child.kill() }, 12000)
    deadline.unref()
    child.once('exit', () => { clearTimeout(deadline) })
    const exited = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('exit', resolve) })
    void exited.catch(() => {})
    const reported = new Promise<string>((resolve, reject) => {
      let output = ''
      child.stdout.on('data', (chunk) => { output += String(chunk); if (output.includes('\n')) resolve(output.trim()) })
      child.once('error', reject)
      child.once('exit', () => { if (!output.includes('\n')) reject(new Error('Native ownership fixture exited before admission report')) })
    })
    return { child, exited, reported }
  })
  try {
    const reports = await Promise.all(children.map(row => row.reported))
    expect(reports.sort()).toEqual(['blocked', 'claimed'])
    for (const row of children) if (row.child.exitCode === null) row.child.stdin.end('release')
    expect(await Promise.all(children.map(row => row.exited))).toEqual([0, 0])
    const nextOwner = open(path), next = nextOwner.claim()
    expect(next.epoch).toBe(2)
    nextOwner.release(next)
  } finally {
    for (const row of children) if (row.child.exitCode === null) row.child.stdin.end('stop')
    await Promise.all(children.map(row => row.exited))
  }
}, 15000)
