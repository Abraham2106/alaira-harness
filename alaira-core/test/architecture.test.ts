/** The layer checker (ADR-D5) against small synthetic trees. */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from './harness.ts'

const script = fileURLToPath(new URL('../scripts/check-architecture.mjs', import.meta.url))

function tree(files: Record<string, string>, exceptions: unknown[] = []): string {
  const root = mkdtempSync(join(tmpdir(), 'alaira-arch-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'architecture.json'), JSON.stringify({
    layers: { domain: { mayImport: ['domain'] }, ports: { mayImport: ['domain', 'ports'] },
      application: { mayImport: ['domain', 'ports', 'application'] }, adapter: { mayImport: ['domain', 'ports', 'application', 'adapter'] } },
    order: ['domain', 'ports', 'application', 'adapter'], ioOnlyIn: ['adapter'], ioModules: ['node:fs'],
    modules: { 'src/domain/*': 'domain', 'src/app/*': 'application', 'src/adapters/*': 'adapter' }, exceptions,
  }))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

const run = (root: string) => spawnSync(process.execPath, [script, `--root=${root}`], { encoding: 'utf8' })

it('accepts imports that point inward', () => {
  const root = tree({ 'src/domain/rule.ts': 'export const x = 1\n', 'src/app/use.ts': "import { x } from '../domain/rule.ts'\n" })
  expect(run(root).status).toBe(0)
})

it('rejects a domain file that imports an adapter or an I/O built-in', () => {
  const root = tree({
    'src/adapters/db.ts': 'export const db = 1\n',
    'src/domain/rule.ts': "import { db } from '../adapters/db.ts'\nimport { readFileSync } from 'node:fs'\n",
  })
  const result = run(root)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('domain imports adapter')
  expect(result.stderr).toContain('io-outside-adapter')
})

it('sees through a barrel that re-exports an adapter', () => {
  const root = tree({
    'src/adapters/db.ts': 'export const db = 1\n',
    'src/adapters/index.ts': "export * from './db.ts'\n",
    'src/domain/index.ts': "export * from '../adapters/index.ts'\n",
    'src/domain/rule.ts': "import { db } from './index.ts'\n",
  })
  expect(run(root).stderr).toContain('domain imports adapter')
})

it('reports import cycles and ignores type-only imports', () => {
  const root = tree({
    'src/domain/a.ts': "import { b } from './b.ts'\nexport const a = 1\n",
    'src/domain/b.ts': "import { a } from './a.ts'\nexport const b = 1\n",
    'src/domain/c.ts': "import type { db } from '../adapters/db.ts'\n",
    'src/adapters/db.ts': 'export const db = 1\n',
  })
  const result = run(root)
  expect(result.stderr).toContain('cycle')
  expect(result.stderr).not.toContain('src/domain/c.ts')
})

it('fails when a listed exception no longer occurs, so the list only shrinks', () => {
  const root = tree({ 'src/domain/rule.ts': 'export const x = 1\n' },
    [{ rule: 'layer', file: 'src/domain/rule.ts', import: 'src/adapters/db.ts' }])
  const result = run(root)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('retired exception still listed')
})

it('rejects ambient time or randomness outside adapters, ignoring comments and explicit dates', () => {
  const ok = tree({
    'src/domain/time.ts': '// new Date() in a comment is fine\nexport const at = (ms: number) => new Date(ms).toISOString()\n',
    'src/adapters/clock.ts': 'export const now = () => new Date().toISOString()\n',
  })
  expect(run(ok).status).toBe(0)
  const bad = tree({ 'src/app/use.ts': 'export const id = () => Math.random()\n' })
  const result = run(bad)
  expect(result.status).toBe(1)
  expect(result.stdout + result.stderr).toContain('ambient-time')
})
