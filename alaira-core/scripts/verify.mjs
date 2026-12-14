// Prints the verified state of the core from live commands. Replaces hand-written status figures.
//   node scripts/verify.mjs [--out=<file.json>]
import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertNode24, formatReport, percentages, tapCounts } from './rules.mjs'

assertNode24()
const root = fileURLToPath(new URL('..', import.meta.url))
const run = (command, args) => spawnSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const git = (...args) => {
  const result = run('git', args)
  if (result.status !== 0) throw new Error('git ' + args[0] + ' failed')
  return result.stdout.trim()
}
const problems = []

const checks = ['scripts/check-imports.mjs', 'scripts/check-architecture.mjs']
const passed = checks.filter(script => {
  const result = run(process.execPath, [script])
  if (result.status !== 0) problems.push(`${script}: ${result.stderr.trim()}`)
  return result.status === 0
}).length

const n1 = { total: 0, passed: 0, failed: 0, skipped: 0 }
for (const pattern of ['test/**/*.test.ts', 'packages/*/test/**/*.test.ts']) {
  const result = run(process.execPath, ['--experimental-transform-types', '--no-warnings', '--test', '--test-reporter=tap', pattern])
  const counts = tapCounts(result.stdout)
  if (!counts.passed || counts.failed || counts.passed + counts.skipped !== counts.total) {
    problems.push(`incomplete or failed test evidence: ${pattern}`)
  }
  for (const key of Object.keys(n1)) n1[key] += counts[key]
  if (result.status !== 0) problems.push(`tests failed: ${pattern}`)
}

// Validate the active hooks of the owning checkout without modifying Git configuration.
const checkout = git('rev-parse', '--show-toplevel')
const standalone = resolve(checkout) === resolve(root)
const hooks = git('rev-parse', '--path-format=absolute', '--git-path', 'hooks')
const expected = standalone ? resolve(root, '.githooks') : resolve(git('rev-parse', '--absolute-git-dir'), 'dsh-hooks')
if (resolve(hooks) !== expected) problems.push('unexpected Git hooks directory')
for (const hook of standalone ? ['commit-msg', 'pre-push'] : ['pre-commit', 'pre-merge-commit', 'pre-push']) {
  try { accessSync(resolve(hooks, hook), constants.X_OK) }
  catch { problems.push('missing or inactive Git hook: ' + hook) }
}
if (!standalone && !existsSync(resolve(hooks, '.dsh-lefthook-owned'))) problems.push('missing DSH hook ownership marker')

// Checks of the surrounding Alaira workspace; skipped when the core is checked out alone.
const workspace = resolve(root, '..')
const patch = resolve(workspace, '.dsh-home/cordis.patch.yml')
if (existsSync(patch)) {
  const text = readFileSync(patch, 'utf8')
  for (const id of ['session-telemetry-otel', 'otel', 'desktop-product-telemetry', 'product-analytics']) {
    if (!new RegExp(`- id: ${id}\\r?\\n\\s+disabled: true`).test(text)) problems.push(`telemetry not disabled: ${id}`)
  }
  if (!/- id: session-log-deepseek\r?\n\s+config:\r?\n\s+enabled: false/.test(text)) problems.push('session upload not disabled')
}
const roadmap = resolve(workspace, 'alaira/ROADMAP.md')
if (existsSync(roadmap)) for (const line of percentages(readFileSync(roadmap, 'utf8'))) problems.push('ROADMAP.md states a percentage: ' + line.trim())

const report = {
  generatedAt: new Date().toISOString(),
  node: process.versions.node,
  git: {
    branch: git('branch', '--show-current'), head: git('rev-parse', '--short', 'HEAD'),
    commits: Number(git('rev-list', '--count', 'HEAD')), dirty: git('status', '--short').split('\n').filter(Boolean),
  },
  n0: { passed, total: checks.length },
  n1,
  // This command never loads a model. Real-inference receipts come from scripts/local-model.mjs.
  n3: { passed: 0, total: 0 },
  problems,
}
console.log(formatReport(report))
const out = process.argv.find(argument => argument.startsWith('--out='))?.slice('--out='.length)
if (out) writeFileSync(resolve(out), JSON.stringify(report, null, 2) + '\n')
process.exitCode = problems.length === 0 ? 0 : 1
