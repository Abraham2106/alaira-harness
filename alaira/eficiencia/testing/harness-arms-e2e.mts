/**
 * Offline rehearsal of the harness-arms measurement (full vs minimal DSH harness, evaluation only).
 * Runs both campaign configs (free-harness-arms-full.json / free-harness-arms-minimal.json) through the launcher and the
 * guarded DSH host against loopback scripted models, on a 2-task reduced Mix catalog with repetitions 1. MOCK: the scripted
 * model never answers the task, so pass counts are expected to be 0; this proves plumbing, not accuracy. No key is read,
 * no provider is contacted, nothing leaves the machine.
 *
 * Proves: both configs parse and differ only by the harness; the minimal components reach the generated DSH patch (and the
 * full arm carries none); the campaign stops after the baseline (run.evaluationOnly) with no proposer round and the summary
 * outcome "evaluated"; re-running a finished arm evaluates nothing again; the policy audit is complete; and prints both
 * arms side by side with pass counts and token cost.
 *
 *   node --experimental-transform-types --no-warnings alaira/eficiencia/testing/harness-arms-e2e.mts
 */
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import type { DshSdkEvaluateOptions } from '../../../alaira-core/src/hosts/dsh-sdk/index.ts'
import { HARNESS_COMPONENTS_PATH, parseHarnessComponents, profilePatchText, profilePersonaSuffix } from '../../../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { runCampaignFromConfig, type CampaignRunSeams } from '../../../alaira-core/src/launcher/compose.ts'
import { expandLocalPaths, LauncherConfigSchema, type LauncherConfig } from '../../../alaira-core/src/launcher/config.ts'
import { replayCampaignCost } from '../../../alaira-core/src/loop/campaign-cost.ts'
import { SelfImprovingJournal } from '../../../alaira-core/src/loop/journal.ts'
import { readRunManifest } from '../../../alaira-core/src/events/manifest.ts'
import { loadTaskCatalog } from '../../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../../alaira-core/src/tasks/partitions.ts'
import { campaignForbiddenStrings, createGuardedDshCampaignEvaluator } from '../egress/campaign-evaluator.ts'
import { campaignResult } from '../round/campaign-result.ts'
import { EgressProxy } from '../egress/proxy.ts'
import { startScriptedToolModel } from './scripted-model.mjs'

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const campaigns = join(root, 'alaira/campanas/dsh-api-v1')
const promptPath = 'userland/prompts/base.txt'
const ARMS = ['full', 'minimal'] as const
type Arm = typeof ARMS[number]

const load = (arm: Arm): LauncherConfig => LauncherConfigSchema.parse(expandLocalPaths(
  JSON.parse(readFileSync(join(campaigns, `free-harness-arms-${arm}.json`), 'utf8')), { ALAIRA_ROOT: root }))
const configs = { full: load('full'), minimal: load('minimal') }

// 1. Both configs parse and differ only by the harness (identity fields aside).
const comparable = (c: LauncherConfig) => JSON.stringify({ ...c, campaignId: '', roots: '', gpu: { ...c.gpu, lockPath: '' },
  run: { ...c.run, goal: '', baseProfileDirectory: '' } })
assert.equal(comparable(configs.full), comparable(configs.minimal), 'arms differ in more than campaignId, roots, lock and profile directory')
for (const arm of ARMS) {
  const c = configs[arm]
  assert.ok(c.campaignId.startsWith('free-'), 'campaignId must start with free-')
  assert.equal(c.run?.repetitions, 10)
  assert.equal(c.run?.outcomeProtocol, 'v2')
  assert.equal(c.run?.taskTokenBudget, 1_000_000)
  assert.equal(c.model.model, 'nvidia/nemotron-3.5-lightning-free')
  assert.equal(c.run?.proposer.kind, 'scripted')
  assert.equal(c.run?.evaluationOnly, true, 'the arms are evaluation-only')
  assert.equal(c.loop.costBudget, undefined, 'no token budget stops an arm')
  assert.ok(c.roots.evaluator.includes(`${c.campaignId}`) && c.roots.proposer.includes(`${c.campaignId}`))
}
assert.notEqual(configs.full.campaignId, configs.minimal.campaignId)

// 2. The two profile directories differ only by the harness components file.
const files = (dir: string, prefix = ''): string[] => readdirSync(join(dir, prefix), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? files(dir, join(prefix, e.name)) : [join(prefix, e.name).replaceAll('\\', '/')]).sort()
const fullFiles = files(configs.full.run!.baseProfileDirectory), minFiles = files(configs.minimal.run!.baseProfileDirectory)
assert.deepEqual(fullFiles, [promptPath])
assert.deepEqual(minFiles, [HARNESS_COMPONENTS_PATH, promptPath].sort())
assert.equal(readFileSync(join(configs.full.run!.baseProfileDirectory, promptPath), 'utf8'),
  readFileSync(join(configs.minimal.run!.baseProfileDirectory, promptPath), 'utf8'))
const minimalComponents = parseHarnessComponents(JSON.parse(readFileSync(join(configs.minimal.run!.baseProfileDirectory, HARNESS_COMPONENTS_PATH), 'utf8')))
assert.deepEqual(minimalComponents, { contextBoundary: true, tools: ['glob', 'grep', 'read'], systemPrompt: 'minimal' })

const expectedPatch = (arm: Arm) => {
  const dir = configs[arm].run!.baseProfileDirectory
  const components = existsSync(join(dir, HARNESS_COMPONENTS_PATH))
    ? parseHarnessComponents(JSON.parse(readFileSync(join(dir, HARNESS_COMPONENTS_PATH), 'utf8'))) : {}
  return profilePatchText(profilePersonaSuffix(dir, [{ path: promptPath }]), components)
}
const patches = { full: expectedPatch('full'), minimal: expectedPatch('minimal') }
assert.ok(patches.minimal.includes('alaira-tool-surface') && patches.minimal.includes('includeHarnessIdentity: false'))
assert.ok(!patches.full.includes('alaira-tool-surface') && !patches.full.includes('includeHarnessIdentity'))

const parent = join(root, '.runtime/efficiency')
mkdirSync(parent, { recursive: true })
const dir = mkdtempSync(join(parent, 'harness-arms-e2e-'))
const close: (() => void)[] = []

interface ArmResult {
  arm: Arm
  stopReason: string
  proposerRounds: number
  outcome: string
  manifestEvaluationOnly: boolean
  rerunStopReason: string
  rerunEvaluations: number
  rerunJournalUnchanged: boolean
  patchReachedHost: boolean
  heldIn: { passed: number, total: number }
  heldOut: { passed: number, total: number }
  auditComplete: number
  auditTotal: number
  violations: number
  tokens: number
  modelCalls: number
  liveRequests: number
  systemBytesFirstRequest: number
  toolsFirstRequest: string[]
}

async function runArm(arm: Arm): Promise<ArmResult> {
  const config = configs[arm]
  const run = config.run!
  const full = loadTaskCatalog(run.catalogDirectory)
  const split = splitTaskCatalog(full, { seed: run.partitionSeed })
  // Two Mix held-in tasks: the reduced catalog re-splits into one held-in and one held-out task.
  const catalogDirectory = join(dir, arm, 'catalog')
  mkdirSync(catalogDirectory, { recursive: true })
  for (const ref of split.heldIn.tasks.slice(0, 2)) copyFileSync(join(run.catalogDirectory, `${ref.id}.task.json`), join(catalogDirectory, `${ref.id}.task.json`))
  const reduced = splitTaskCatalog(loadTaskCatalog(catalogDirectory), { seed: run.partitionSeed })
  assert.equal(reduced.heldIn.tasks.length, 1)
  assert.equal(reduced.heldOut.tasks.length, 1)

  const evaluatorRoot = join(dir, arm, 'evaluator')
  const campaignDir = join(evaluatorRoot, 'campaigns', config.campaignId)
  const gatewayDir = join(campaignDir, 'gateway')
  mkdirSync(gatewayDir, { recursive: true })
  const captureModel = await startScriptedToolModel({ rehearsalPatch: true })
  const upstream = await startScriptedToolModel({ rehearsalPatch: true })
  const captureProxy = await new EgressProxy({ upstream: captureModel.url, key: 'loopback', log: join(gatewayDir, 'capture.jsonl'), mode: 'audit' }).start()
  const liveProxy = await new EgressProxy({ upstream: upstream.url, key: 'loopback', log: join(gatewayDir, 'egress.jsonl') }).start()
  close.push(() => { captureProxy.close(); liveProxy.close(); captureModel.close(); upstream.close() })
  const evaluator = createGuardedDshCampaignEvaluator({
    root, gatewayDir, evaluatorRoot, captureProxy, liveProxy, model: config.model.model, maxTokens: run.maxTokens ?? null,
    upstreamHost: 'loopback-rehearsal', forbiddenStrings: campaignForbiddenStrings(root), bridge: 'v2',
    ...(config.model.contextWindow === undefined ? {} : { contextWindow: config.model.contextWindow }),
    ...(run.taskTokenBudget === undefined ? {} : { taskTokenBudget: run.taskTokenBudget }),
  })
  const seenPatches: (string | undefined)[] = []
  const observed: NonNullable<CampaignRunSeams['auditedDshEvaluator']> = {
    acceptsCanonicalProfilePatch: evaluator.acceptsCanonicalProfilePatch,
    ...(evaluator.taskTokenBudget === undefined ? {} : { taskTokenBudget: evaluator.taskTokenBudget }),
    fingerprint: () => evaluator.fingerprint(),
    async evaluate(definition, driver, request, authority, options?: DshSdkEvaluateOptions) {
      seenPatches.push(options?.canonicalProfilePatch)
      return evaluator.evaluate(definition, driver, request, authority, options)
    },
  }
  const armConfig = {
    ...config, roots: { evaluator: evaluatorRoot, proposer: join(dir, arm, 'proposer') },
    gpu: { ...config.gpu, lockPath: join(dir, arm, 'campaign.lock') },
    run: { ...run, catalogDirectory, repetitions: 1 },
  }
  const output = await runCampaignFromConfig(armConfig, { auditedDshEvaluator: observed, auditedTaskConcurrency: 1 })
  const manifest = await readRunManifest(join(campaignDir, 'manifest.json'))

  // A finished evaluation-only arm run again must answer from its journal, without dispatching any task.
  const journalPath = join(campaignDir, 'journal.sqlite')
  const before = JSON.stringify(await SelfImprovingJournal.readSnapshot(journalPath))
  const dispatched = seenPatches.length
  const rerun = await runCampaignFromConfig(armConfig, { auditedDshEvaluator: observed, auditedTaskConcurrency: 1 })
  const rerunEvaluations = seenPatches.length - dispatched
  const rerunJournalUnchanged = JSON.stringify(await SelfImprovingJournal.readSnapshot(journalPath)) === before

  const journal = await SelfImprovingJournal.open(journalPath)
  close.push(() => journal.close())
  const steps = journal.readSteps()
  const baseline = steps.filter(s => s.step === 'evaluate')
  assert.equal(baseline.length, 1, 'exactly one baseline evaluation')
  assert.equal(steps.filter(s => s.step === 'candidate_evaluate').length, 0, 'no proposer candidate was evaluated')
  const cost = replayCampaignCost(steps)
  const db = new DatabaseSync(join(campaignDir, 'evidence.sqlite'), { readOnly: true })
  const part = { heldIn: { passed: 0, total: 0 }, heldOut: { passed: 0, total: 0 } }
  let auditComplete = 0, auditTotal = 0, violations = 0
  try {
    const rows = db.prepare('select partition_name, status, policy_audit from observations where evaluation_id = ?')
      .all(baseline[0]!.payload.evaluationId) as { partition_name: string, status: string | null, policy_audit: string | null }[]
    for (const row of rows) {
      const bucket = row.partition_name === 'heldIn' ? part.heldIn : part.heldOut
      bucket.total++
      if (row.status === 'pass') bucket.passed++
      const audit = row.policy_audit === null ? null : JSON.parse(row.policy_audit)
      auditTotal++
      if (audit?.state === 'complete') auditComplete++
      violations += audit?.violations ?? 0
    }
  } finally { db.close() }
  const first = upstream.requests[0] === undefined ? undefined : JSON.parse(upstream.requests[0])
  const system = first?.messages?.find((m: { role: string }) => m.role === 'system')
  const text = (c: unknown) => typeof c === 'string' ? c : Array.isArray(c) ? c.map((p: { text?: string }) => p.text ?? '').join('') : ''
  return {
    arm, stopReason: output.result.stopReason, proposerRounds: output.result.roundsCompleted,
    outcome: campaignResult(steps, output.result.stopReason).outcome, manifestEvaluationOnly: manifest?.plan.evaluationOnly === true,
    rerunStopReason: rerun.result.stopReason, rerunEvaluations, rerunJournalUnchanged,
    patchReachedHost: seenPatches.length > 0 && seenPatches.every(p => p === patches[arm]),
    heldIn: part.heldIn, heldOut: part.heldOut, auditComplete, auditTotal, violations,
    tokens: cost.spentCost, modelCalls: baseline[0]!.payload.cost?.modelCalls ?? 0, liveRequests: upstream.requests.length,
    systemBytesFirstRequest: Buffer.byteLength(text(system?.content)),
    toolsFirstRequest: (first?.tools ?? []).map((t: { function?: { name?: string } }) => t.function?.name ?? '?').sort(),
  }
}

try {
  const results: Record<Arm, ArmResult> = { full: await runArm('full'), minimal: await runArm('minimal') }
  const checks: Record<string, boolean> = {}
  for (const arm of ARMS) {
    const r = results[arm]
    checks[`${arm}:stoppedAfterBaseline`] = r.stopReason === 'evaluation_only' && r.proposerRounds === 0
    checks[`${arm}:outcomeEvaluated`] = r.outcome === 'evaluated' && r.manifestEvaluationOnly
    checks[`${arm}:rerunDidNotReevaluate`] = r.rerunStopReason === 'evaluation_only' && r.rerunEvaluations === 0 && r.rerunJournalUnchanged
    checks[`${arm}:profilePatchReachedHost`] = r.patchReachedHost
    checks[`${arm}:policyAuditComplete`] = r.auditTotal === 2 && r.auditComplete === r.auditTotal && r.violations === 0
    checks[`${arm}:bothPartitionsEvaluated`] = r.heldIn.total === 1 && r.heldOut.total === 1
    checks[`${arm}:tokensRecorded`] = Number.isSafeInteger(r.tokens) && r.tokens > 0
  }
  checks['minimal:toolsNarrowedToReadOnly'] = JSON.stringify(results.minimal.toolsFirstRequest) === JSON.stringify(['glob', 'grep', 'read'])
  checks['full:toolsNotNarrowed'] = results.full.toolsFirstRequest.length > 3 && results.full.toolsFirstRequest.includes('read')
  checks['minimal:systemSmallerThanFull'] = results.minimal.systemBytesFirstRequest < results.full.systemBytesFirstRequest
  const values = Object.values(checks)
  const passed = values.filter(Boolean).length
  console.log('MOCK (loopback scripted model, repetitions 1, 1 held-in + 1 held-out task): plumbing only, not accuracy')
  console.table(ARMS.map(arm => { const r = results[arm]; return {
    arm, heldIn: `${r.heldIn.passed}/${r.heldIn.total}`, heldOut: `${r.heldOut.passed}/${r.heldOut.total}`,
    audit: `${r.auditComplete}/${r.auditTotal}`, tokens: r.tokens, modelCalls: r.modelCalls, systemBytes: r.systemBytesFirstRequest,
    tools: r.toolsFirstRequest.length } }))
  console.log(JSON.stringify({ passed, total: values.length, checks, results }, null, 2))
  if (passed !== values.length) process.exitCode = 1
} finally {
  for (const dispose of close.reverse()) { try { dispose() } catch { /* best effort */ } }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
