import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { expect } from '../harness.ts'

interface PreMergeDependencies {
  readonly cwd: string
  readonly runStructural: (root: string) => number
  readonly verifyReceipt: (root: string, config: string, receipt: string) => number
}

interface PreMergeResult {
  readonly code: number
  readonly message: string
}

interface PreMergeModule {
  readonly preMerge: (args: readonly string[], dependencies: PreMergeDependencies) => PreMergeResult
}

const scriptUrl = new URL('../../scripts/pre-merge-check.mjs', import.meta.url).href
const { preMerge } = await import(scriptUrl) as PreMergeModule

interface Repository {
  readonly root: string
  readonly base: string
  readonly cleanup: () => void
}

function git(root: string, args: readonly string[]): string {
  return execFileSync('git', [...args], { cwd: root, encoding: 'utf8' }).trim()
}

function writeFile(root: string, relativePath: string, contents: string): void {
  const path = join(root, relativePath)
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, contents)
}

function createRepository(): Repository {
  const root = mkdtempSync(join(tmpdir(), 'alaira pre-merge repo '))
  git(root, ['init', '--quiet'])
  writeFile(root, 'src/evals/watched.ts', 'export const value = 1\n')
  writeFile(root, 'src/evals/rename-me.ts', 'export const renamed = true\n')
  writeFile(root, 'docs/guide.md', '# Guide\n')
  writeFile(root, 'receipts/valid.json', '{"receipt":"fixture"}\n')
  writeFile(root, 'config/evals.json', '{"config":"fixture"}\n')
  writeFile(root, 'config/profile.yml', 'profile: fixture\n')
  git(root, ['add', '-A'])
  git(root, ['-c', 'user.name=Pre-merge test', '-c', 'user.email=pre-merge@example.invalid', 'commit', '--quiet', '-m', 'fixture'])
  const base = git(root, ['rev-parse', 'HEAD'])

  return {
    root,
    base,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

function dependencies(
  root: string,
  runStructural: (path: string) => number = () => 0,
  verifyReceipt: (path: string, config: string, receipt: string) => number = () => 0,
): PreMergeDependencies {
  return { cwd: root, runStructural, verifyReceipt }
}

function baseArgs(base: string): string[] {
  return ['--base', base]
}

test('returns success for docs-only changes in a repository path with spaces', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  writeFile(repository.root, 'docs/guide.md', '# Updated documentation\n')
  const receiptChecks: string[] = []

  const result = preMerge(
    baseArgs(repository.base),
    dependencies(
      repository.root,
      () => 0,
      root => { receiptChecks.push(root); return 0 },
    ),
  )

  expect(result.code).toBe(0)
  expect(receiptChecks).toEqual([])
  expect(repository.root.includes(' ')).toBe(true)
})

test('requires a valid receipt for committed changes under src/evals', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  writeFile(repository.root, 'src/evals/watched.ts', 'export const value = 2\n')
  git(repository.root, ['add', '-A'])
  git(repository.root, ['-c', 'user.name=Pre-merge test', '-c', 'user.email=pre-merge@example.invalid', 'commit', '--quiet', '-m', 'change watched source'])
  const verifierCalls: string[] = []

  const result = preMerge(
    baseArgs(repository.base),
    dependencies(
      repository.root,
      () => 0,
      (root, config, receipt) => {
        verifierCalls.push([root, config, receipt].join('|'))
        return 0
      },
    ),
  )

  expect(result.code).toBe(3)
  expect(verifierCalls).toEqual([])
})

test('requires a receipt for dirty watched source too', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  writeFile(repository.root, 'src/evals/watched.ts', 'export const value = 3\n')

  const result = preMerge(baseArgs(repository.base), dependencies(repository.root))

  expect(result.code).toBe(3)
})

test('detects a committed rename of watched code', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  renameSync(
    join(repository.root, 'src/evals/rename-me.ts'),
    join(repository.root, 'src/evals/renamed.ts'),
  )
  git(repository.root, ['add', '-A'])
  git(repository.root, ['-c', 'user.name=Pre-merge test', '-c', 'user.email=pre-merge@example.invalid', 'commit', '--quiet', '-m', 'rename watched source'])

  const result = preMerge(baseArgs(repository.base), dependencies(repository.root))

  expect(result.code).toBe(3)
})

test('detects a committed deletion of watched code', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  unlinkSync(join(repository.root, 'src/evals/rename-me.ts'))
  git(repository.root, ['add', '-A'])
  git(repository.root, ['-c', 'user.name=Pre-merge test', '-c', 'user.email=pre-merge@example.invalid', 'commit', '--quiet', '-m', 'delete watched source'])

  const result = preMerge(baseArgs(repository.base), dependencies(repository.root))

  expect(result.code).toBe(3)
})

test('runs structural and receipt gates for a watched change with supplied paths', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  writeFile(repository.root, 'src/evals/watched.ts', 'export const value = 4\n')
  git(repository.root, ['add', '-A'])
  git(repository.root, ['-c', 'user.name=Pre-merge test', '-c', 'user.email=pre-merge@example.invalid', 'commit', '--quiet', '-m', 'change watched source'])
  const structuralRoots: string[] = []
  const receiptArguments: string[][] = []

  const result = preMerge(
    [
      ...baseArgs(repository.base),
      '--receipt', 'receipts/valid.json',
      '--config', 'config/evals.json',
      '--profile', 'config/profile.yml',
    ],
    dependencies(
      repository.root,
      root => { structuralRoots.push(root); return 0 },
      (root, config, receipt) => {
        receiptArguments.push([root, config, receipt])
        return 0
      },
    ),
  )

  expect(result.code).toBe(0)
  expect(structuralRoots).toEqual([repository.root])
  expect(receiptArguments).toEqual([[
    repository.root,
    join(repository.root, 'config/evals.json'),
    join(repository.root, 'receipts/valid.json'),
  ]])
})

test('returns a failing result when a structural gate fails', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  writeFile(repository.root, 'src/evals/watched.ts', 'export const value = 5\n')
  git(repository.root, ['add', '-A'])
  git(repository.root, ['-c', 'user.name=Pre-merge test', '-c', 'user.email=pre-merge@example.invalid', 'commit', '--quiet', '-m', 'change watched source'])

  const result = preMerge(
    [...baseArgs(repository.base), '--receipt', 'receipts/valid.json', '--config', 'config/evals.json'],
    dependencies(repository.root, () => 1, () => 0),
  )

  expect(result.code).not.toBe(0)
})

test('returns a failing result when receipt verification fails', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  writeFile(repository.root, 'src/evals/watched.ts', 'export const value = 6\n')
  git(repository.root, ['add', '-A'])
  git(repository.root, ['-c', 'user.name=Pre-merge test', '-c', 'user.email=pre-merge@example.invalid', 'commit', '--quiet', '-m', 'change watched source'])

  const result = preMerge(
    [...baseArgs(repository.base), '--receipt', 'receipts/valid.json', '--config', 'config/evals.json'],
    dependencies(repository.root, () => 0, () => 1),
  )

  expect(result.code).not.toBe(0)
})

test('throws when the base ref begins with a dash', t => {
  const repository = createRepository()
  t.after(repository.cleanup)

  assert.throws(() => preMerge(
    baseArgs('-bad-ref'),
    dependencies(repository.root),
  ))
})

test('docs-only commits do not require receipt verification', t => {
  const repository = createRepository()
  t.after(repository.cleanup)
  writeFile(repository.root, 'docs/guide.md', '# New docs\n')
  git(repository.root, ['add', '-A'])
  git(repository.root, ['-c', 'user.name=Pre-merge test', '-c', 'user.email=pre-merge@example.invalid', 'commit', '--quiet', '-m', 'docs only'])

  const result = preMerge(baseArgs(repository.base), dependencies(repository.root))

  expect(result.code).toBe(0)
})
