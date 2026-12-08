/**
 * Does real DSH work against an OpenAI-compatible gateway (e.g. Vercel AI Gateway) through the enforced egress proxy?
 * One synthetic task only (no catalog data leaves the machine): read a two-line file and answer its sum as JSON.
 *   1. capture: DSH against the loopback stand-in, proxy in audit mode, to derive the enforced scope;
 *   2. live: the same DSH run, proxy in enforce mode, upstream = the gateway, key read from the environment.
 * Prints a content-free receipt. The key is never printed or written.
 *
 *   node --experimental-transform-types --no-warnings alaira/eficiencia/testing/gateway-probe.mts
 * Default: the configured provider (ALAIRA_PROVIDER, default vercel) with its key from the environment or .env.local.
 * Override with GATEWAY_URL, GATEWAY_MODEL and GATEWAY_KEY_ENV (the name of the variable holding the key).
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTaskCatalog } from '../../../alaira-core/src/tasks/catalog.ts'
import { EgressProxy } from '../egress/proxy.ts'
import type { EgressScope } from '../egress/policy.ts'
import { FixtureIndex } from '../egress/provenance.ts'
import { parseOutboundRequest } from '../egress/request.ts'
import { EvaluationEnvironment } from '../round/environment.ts'
import { startScriptedToolModel } from './scripted-model.mjs'
import { CREDENTIAL_MARKERS, CREDENTIAL_PATTERNS, loadUpstreamKey, selectUpstream } from '../egress/upstream.ts'

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const configured = selectUpstream()
const upstreamURL = process.env.GATEWAY_URL ?? configured.url
const model = process.env.GATEWAY_MODEL ?? 'stealth/tinsel-alpha'
const key = process.env.GATEWAY_KEY_ENV ? process.env[process.env.GATEWAY_KEY_ENV]?.trim() ?? '' : loadUpstreamKey(root, configured)
if (!/^https:\/\//.test(upstreamURL) || !model || !key) throw new Error('set GATEWAY_URL (https), GATEWAY_MODEL and GATEWAY_KEY_ENV')

const dir = mkdtempSync(join(root, '.runtime/efficiency/gateway-probe-'))
const catalogDir = join(dir, 'catalog'); mkdirSync(catalogDir)
const fixtures = { 'notes/amounts.txt': 'alpha 3\nbeta 4\n' }
const instructions = 'Read notes/amounts.txt with the read tool. Add the numbers in it and answer only with JSON of the form {"total": "<sum as a string>"}.'
writeFileSync(join(catalogDir, 'gw-sum-01.task.json'), JSON.stringify({ suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'gw-sum-01', version: '1.0.0',
  title: 'Synthetic gateway probe', modality: 'text', input: { instructions, fixtures },
  verifier: { kind: 'json-subset', expected: { total: '7' }, allowExtra: false }, metric: { name: 'task-complete', unit: 'ratio' }, requires: ['text'] }, null, 2))
const task = loadTaskCatalog(catalogDir).list()[0]!

const environment = new EvaluationEnvironment({ root, dir, model, maxOutput: 4096, taskDeadlineMs: 300_000,
  baseComponents: { contextBoundary: true, tools: ['glob', 'grep', 'read'] }, change: {} })
const seed: EgressScope = { task: task.manifest.id, arm: 'base', instructions, model, maxTokens: 4096, toolsDigest: '', systemDigest: '',
  reminders: {}, skills: new Set(), fixtures: new FixtureIndex(fixtures),
  forbidden: { strings: [root, homedir(), userInfo().username, ...CREDENTIAL_MARKERS, key].flatMap(s => [s, s.replace(/\\/g, '/')]).filter(s => s.length > 3),
    patterns: [...CREDENTIAL_PATTERNS, /Time sampled/, /\btime zone\b/i] } }

// 1. Capture against the loopback stand-in to pin the request shape this DSH deployment sends.
const standIn = await startScriptedToolModel()
const audit = await new EgressProxy({ upstream: standIn.url, key: 'loopback', log: join(dir, 'capture.jsonl'), mode: 'audit' }).start()
let first: string
try {
  const { result, report } = await audit.within(seed, () => environment.bind(audit.url, 'capture').evaluate(task, 'base'))
  if (result.status !== 'fulfilled' || !report.captured[0]) throw new Error('capture failed')
  first = report.captured[0]
} finally { audit.close(); standIn.close() }
const p1 = parseOutboundRequest(first, instructions)
const reminders = (kind: string) => new Set(p1.user.filter(m => m.kind === kind).map(m => m.text))
const scope: EgressScope = { ...seed, toolsDigest: p1.toolsDigest, systemDigest: p1.systemDigest, staticOptionsDigest: p1.staticOptionsDigest,
  reminders: { 'session-context': reminders('session-context'), 'inherited-instructions': reminders('inherited-instructions') },
  skills: new Set(p1.user.flatMap(m => m.skills ?? [])), skillCatalogs: reminders('skill-catalog') }

// 2. Live: enforced proxy in front of the gateway.
const proxy = await new EgressProxy({ upstream: upstreamURL, key, log: join(dir, 'live.jsonl') }).start()
const started = Date.now()
try {
  const sdk = environment.bind(proxy.url, 'live')
  const { result, report } = await proxy.within(scope, () => sdk.evaluate(task, 'base'))
  const value: any = result.status === 'fulfilled' ? result.value : null
  const receipt = { dir, upstream: new URL(upstreamURL).host, model, wallMs: Date.now() - started,
    outcome: result.status, error: result.status === 'rejected' ? String((result.reason as Error)?.message ?? result.reason).slice(0, 200) : null,
    verdict: value?.status ?? null, usage: value?.usage ?? null, cost: value?.cost ?? null, policyAudit: value?.policyAudit ?? null,
    egress: { forwarded: report.forwarded, blocked: report.blocked, rules: [...new Set(report.violations.map(v => v.rule))], rateLimit: report.rateLimit },
    observation: sdk.lastObservation(), capturedRequestBytes: first.length }
  writeFileSync(join(dir, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n')
  console.log(JSON.stringify(receipt, null, 2))
} finally { proxy.close() }
