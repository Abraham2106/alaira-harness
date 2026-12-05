// Run only a fixed deterministic probe through an installed, pinned DSH source checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { verifySmokeExecutionReport } from '../src/evals/smoke-execution-report.ts'

const pinned = '1685b5d97d63ea2df7483a89f1c658867efba1c3'
assert.equal(process.versions.node.split('.')[0], '24', 'Node 24 required')
assert.equal(process.argv.length, 3, 'Provide the installed DSH source checkout as the sole argument')
const source = resolve(process.argv[2])
const git = spawnSync('git', ['-C', source, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' })
assert.ok(git.status === 0 && git.stdout === '', 'DSH tracked sources must be clean')
assert.equal(spawnSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim(), pinned)
const core = fileURLToPath(new URL('../', import.meta.url))
const tsx = pathToFileURL(createRequire(join(source, 'package.json')).resolve('tsx/esm')).href
const root = mkdtempSync(join(tmpdir(), 'alaira-dsh-receipt-probe-'))
const json = (path, data) => writeFileSync(join(root, path), JSON.stringify(data))
const version = '1.0.0', taskId = 'receipt-v3-probe', runId = 'receipt-v3-keyless'
try {
  for (const path of ['home', 'tmp', 'suite/samples', 'suite/rubrics', 'reserved']) mkdirSync(join(root, path), { recursive: true })
  const task = { suite: 'alaira-task-suite', suiteVersion: version, id: taskId, version, title: 'Trusted receipt probe', modality: 'text',
    input: { instructions: 'Return the tool probe result as a JSON object.', fixtures: {} }, verifier: { kind: 'json-subset', expected: {} }, requires: ['text'] }
  json(`suite/${taskId}.task.json`, task)
  json(`suite/${taskId}.case.json`, { format: 'alaira-product-case', formatVersion: 1, taskId, taskVersion: version, family: 'F1', category: 'typical', split: 'dev', critical: false, smoke: true, groupId: taskId, origin: 'authored', status: 'draft', author: 'agent:test' })
  json(`suite/samples/${taskId}.samples.json`, { format: 'alaira-case-samples', formatVersion: 1, correct: [{ text: '{}' }], incorrect: [{ text: 'invalid json' }, { text: 'other invalid json' }], cheating: [{ text: 'third invalid json' }] })
  json('suite/policy.json', { version: 1, status: 'draft', repetitions: 1, total: { floor: 0.8, mode: 'point' }, families: [], maxUnknownRate: 0.1, smokeMinPassed: 1 })
  json('reserved/reserve-only.task.json', { ...task, id: 'reserve-only', input: { instructions: 'Reserved synthetic task excluded from the measured suite.', fixtures: {} } })
  writeFileSync(join(root, 'probe.patch.yml'), '- insert:\n    - id: alaira-tool-probe\n      name: ' + JSON.stringify(join(core, 'hosts-patches/tool-probe-model.mjs').replaceAll('\\', '/')) + '\n- id: session-log-deepseek\n  config:\n    enabled: false\n')
  json('eval.json', { version: 1, runId, roots: { evaluator: join(root, 'eval') }, suiteDirectory: join(root, 'suite'), reservedCatalogDirectory: join(root, 'reserved'),
    host: { kind: 'dsh-sdk', command: join(source, 'apps/cli/src/bin.ts'), nodePath: process.execPath, nodeArgs: ['--import', tsx], patches: [join(root, 'probe.patch.yml')] },
    variants: [{ key: 'trusted-keyless', provider: 'alaira-tool-probe', model: 'tool-probe', maxTokens: 512, pricing: { kind: 'api', currency: 'USD', inputPerMTok: 0, outputPerMTok: 0, asOf: '2026-12-05', source: 'synthetic probe; no billing' } }], turnTimeoutMs: 120_000 })
  const env = { PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter), HOME: join(root, 'home'), TMPDIR: join(root, 'tmp'),
    TSX_TSCONFIG_PATH: join(source, 'tsconfig.json'), DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED', DSH_PERMISSION_MODE: 'workspace-write' }
  for (const [command, extra] of [['validate', []], ['run', ['--split', 'dev', '--smoke', '--phase', 'execute']], ['report', ['--split', 'dev', '--smoke']]]) {
    const child = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', join(core, 'bin/alaira.ts'), 'eval', command, join(root, 'eval.json'), ...extra], { env, timeout: 150_000, stdio: 'ignore' })
    assert.equal(child.status, 0, 'Probe step did not succeed: ' + command)
  }
  const report = JSON.parse(readFileSync(join(root, 'eval', 'reports', runId + '-dev-smoke.json'), 'utf8'))
  const totals = verifySmokeExecutionReport(report)
  assert.equal(report.version, 3)
  assert.deepEqual(totals, [{ planned: 1, attempted: 1, turnsCompleted: 1, responded: 1, passed: 1, failed: 0, judgePending: 0, infraErrors: 0, unknown: 0, modelCalls: 1, tokens: 2, tokenCostComplete: true }])
  const [{ metering, billing }] = report.results[0].details
  assert.deepEqual(metering, { attempts: [{ state: 'committed', turn: 1, step: 1, finishReason: 'stop', generationId: null, uncachedInputTokens: 1, outputTokens: 1, cacheReadTokens: null, cacheWriteTokens: null, reportedTotalTokens: null }], retriesStarted: 0, retryEvents: 0 })
  assert.deepEqual(billing, { providerReportedUsd: null, estimated: { currency: 'USD', amount: 0 } })
  console.log(JSON.stringify({ dshRevision: pinned, node: process.versions.node, totals, metering, billing, realModelRuns: 0 }, null, 2))
} finally { rmSync(root, { recursive: true, force: true, maxRetries: 4 }) }
