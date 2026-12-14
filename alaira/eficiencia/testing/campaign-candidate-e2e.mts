/**
 * Runs candidate selection through the campaign launcher and its guarded DSH host using only loopback models.
 * Requires the source checkout's DSH dependencies.
 *
 *   node --experimental-transform-types --no-warnings alaira/eficiencia/testing/campaign-candidate-e2e.mts
 */
import assert from 'node:assert/strict'
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { DshSdkEvaluateOptions } from '../../../alaira-core/src/hosts/dsh-sdk/index.ts'
import { HARNESS_COMPONENTS_PATH, parseHarnessComponents, profilePatchText, profilePersonaSuffix } from '../../../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { runCampaignFromConfig, type CampaignRunSeams } from '../../../alaira-core/src/launcher/compose.ts'
import { expandLocalPaths, LauncherConfigSchema } from '../../../alaira-core/src/launcher/config.ts'
import { SelfImprovingJournal } from '../../../alaira-core/src/loop/journal.ts'
import { loadTaskCatalog } from '../../../alaira-core/src/tasks/catalog.ts'
import { resolvePartitionTask, splitTaskCatalog } from '../../../alaira-core/src/tasks/partitions.ts'
import type { EvaluationRequestPort, ModelDriverPort } from '../../../alaira-core/src/tasks/ports.ts'
import { campaignForbiddenStrings, createGuardedDshCampaignEvaluator } from '../egress/campaign-evaluator.ts'
import { EgressBlockedError } from '../egress/guarded-evaluator.ts'
import { EgressProxy } from '../egress/proxy.ts'
import { messageText, parseOutboundRequest } from '../egress/request.ts'
import { startScriptedToolModel } from './scripted-model.mjs'

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const marker = 'ZX-DSH-CAMPAIGN-CANDIDATE-a53c'
const promptPath = 'userland/prompts/base.txt'
const config = LauncherConfigSchema.parse(expandLocalPaths(JSON.parse(readFileSync(
  join(root, 'alaira/campanas/dsh-api-v1/mix-guarded-r1.json'), 'utf8',
)), { ALAIRA_ROOT: root }))
const run = config.run
assert.ok(run?.maxTokens)

const fullCatalog = loadTaskCatalog(run.catalogDirectory)
const partition = { seed: 'agent-v1-mix' }
const mixHeldIn = splitTaskCatalog(fullCatalog, partition).heldIn.tasks
const fixture = 'shards/alder/day-01.csv'

interface ObservedEvaluation {
  readonly driver: ModelDriverPort
  readonly request: EvaluationRequestPort
  readonly options: DshSdkEvaluateOptions | undefined
  readonly requests: readonly string[]
}

const parent = join(root, '.runtime/efficiency')
mkdirSync(parent, { recursive: true })
const dir = mkdtempSync(join(parent, 'campaign-candidate-e2e-'))
const close: (() => void)[] = []
try {
  // Both tasks come from Mix held-in. The reduced catalog gives the launcher one task per evaluated partition.
  const catalogDirectory = join(dir, 'catalog')
  mkdirSync(catalogDirectory)
  for (const ref of mixHeldIn.slice(0, 2)) {
    assert.ok(resolvePartitionTask(fullCatalog, ref).manifest.input.fixtures[fixture], 'missing read fixture')
    const file = `${ref.id}.task.json`
    copyFileSync(join(run.catalogDirectory, file), join(catalogDirectory, file))
  }
  const catalog = loadTaskCatalog(catalogDirectory)
  const split = splitTaskCatalog(catalog, partition)
  assert.equal(split.heldIn.tasks.length, 1)
  assert.equal(split.heldOut.tasks.length, 1)
  const task = resolvePartitionTask(catalog, split.heldIn.tasks[0]!)
  const instructions = task.manifest.input.instructions
  assert.ok(instructions)

  const candidate = join(dir, 'candidate')
  cpSync(run.baseProfileDirectory, candidate, { recursive: true })
  const prompt = join(candidate, promptPath)
  const candidatePrompt = readFileSync(prompt, 'utf8').trimEnd() + '\n' + marker + '\n'
  writeFileSync(prompt, candidatePrompt)
  const patchFrom = (profile: string) => profilePatchText(profilePersonaSuffix(profile, [{ path: promptPath }]),
    parseHarnessComponents(JSON.parse(readFileSync(join(profile, HARNESS_COMPONENTS_PATH), 'utf8'))))
  const basePatch = patchFrom(run.baseProfileDirectory)
  const candidatePatch = patchFrom(candidate)
  const patchesFile = join(dir, 'proposer.json')
  writeFileSync(patchesFile, JSON.stringify({ rounds: [[{
    relativePath: promptPath, content: candidatePrompt,
    audit: { targetSignature: 'fixture', surface: 'prompt', expectedEffect: 'Expose the candidate marker', regressionRisks: [] },
  }]] }))

  const evaluatorRoot = join(dir, 'evaluator')
  const campaignDir = join(evaluatorRoot, 'campaigns', config.campaignId)
  const gatewayDir = join(campaignDir, 'gateway')
  mkdirSync(gatewayDir, { recursive: true })
  const captureModel = await startScriptedToolModel({ readFixture: { path: fixture } })
  close.push(() => captureModel.close())
  let tamper = false
  const upstream = await startScriptedToolModel({ readFixture: { path: fixture, beforeRead: () => {
    if (!tamper) return
    // Change the live DSH fixture after capture has pinned the scope, before DSH executes the scripted read.
    const workRoot = join(evaluatorRoot, 'work')
    const jobs = readdirSync(workRoot, { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name.startsWith('eval-'))
    assert.equal(jobs.length, 1)
    const path = join(workRoot, jobs[0]!.name, 'workspace', fixture)
    const content = readFileSync(path, 'utf8')
    writeFileSync(path, content.replace(/^[^\r\n]+/, 'synthetic altered fixture line 7b2c'))
  } } })
  close.push(() => upstream.close())
  const captureProxy = new EgressProxy({ upstream: captureModel.url, key: 'loopback', log: join(gatewayDir, 'capture.jsonl'), mode: 'audit' })
  close.push(() => captureProxy.close())
  await captureProxy.start()
  const liveProxy = new EgressProxy({ upstream: upstream.url, key: 'loopback', log: join(gatewayDir, 'egress.jsonl') })
  close.push(() => liveProxy.close())
  await liveProxy.start()
  const evaluator = createGuardedDshCampaignEvaluator({
    root, gatewayDir, evaluatorRoot, captureProxy, liveProxy, model: config.model.model, maxTokens: run.maxTokens,
    upstreamHost: 'loopback-rehearsal', forbiddenStrings: campaignForbiddenStrings(root), bridge: 'v2',
    minimalPersona: process.env.ALAIRA_MINIMAL_PERSONA === '1',
  })

  const heldIn: ObservedEvaluation[] = []
  const observed: NonNullable<CampaignRunSeams['auditedDshEvaluator']> = {
    acceptsCanonicalProfilePatch: evaluator.acceptsCanonicalProfilePatch,
    fingerprint: () => evaluator.fingerprint(),
    async evaluate(definition, driver, request, authority, options) {
      const start = upstream.requests.length
      const result = await evaluator.evaluate(definition, driver, request, authority, options)
      if (definition.manifest.id === task.manifest.id) heldIn.push({ driver, request, options, requests: upstream.requests.slice(start) })
      return result
    },
  }
  await runCampaignFromConfig({
    ...config, roots: { evaluator: evaluatorRoot, proposer: join(dir, 'proposer') },
    gpu: { ...config.gpu, lockPath: join(dir, 'campaign.lock') },
    run: { ...run, catalogDirectory, proposer: { kind: 'scripted', patchesFile } },
  }, { auditedDshEvaluator: observed, auditedTaskConcurrency: 1 })
  const journal = await SelfImprovingJournal.open(join(campaignDir, 'journal.sqlite'))
  close.push(() => journal.close())
  const steps = journal.readSteps()
  const candidateEvaluations = steps.filter(step => step.step === 'candidate_evaluate')
  const decisions = steps.filter(step => step.step === 'candidate_gate')
  const [base, selected] = heldIn
  const checks: Record<string, boolean> = {
    campaignDecided: candidateEvaluations.length === 1 && decisions.length === 1,
    baseCanonicalPatch: base?.options?.canonicalProfilePatch === basePatch && base.options.patches === undefined,
    candidateCanonicalPatch: selected?.options?.canonicalProfilePatch === candidatePatch && selected.options.patches === undefined,
    twoLiveRequestsPerProfile: heldIn.length === 2 && base?.requests.length === 2 && selected?.requests.length === 2,
  }
  const markerLine = `\\n${marker}`
  for (const turn of [0, 1]) {
    const baseline = base?.requests[turn]
    const revision = selected?.requests[turn]
    const messages: { role: string, content: unknown }[] = revision === undefined ? [] : JSON.parse(revision).messages
    checks[`baseMarkerAbsentTurn${turn + 1}`] = baseline !== undefined && !baseline.includes(marker)
    checks[`candidateSystemMarkerTurn${turn + 1}`] = messages.some(message => message.role === 'system'
      && messageText(message.content).split('\n').includes(marker))
    checks[`sameBytesWithoutMarkerTurn${turn + 1}`] = revision !== undefined && revision.replace(markerLine, '') === baseline
  }
  const secondRequest = selected?.requests[1]
  const toolResults = secondRequest === undefined ? [] : parseOutboundRequest(secondRequest, instructions).toolResultCalls
  checks.candidateReadResult = toolResults.length === 1 && toolResults[0]?.tool === 'read'

  const start = upstream.requests.length
  let refusal: unknown
  if (selected !== undefined) {
    tamper = true
    const { signal } = new AbortController()
    const authority = { signal, alive: () => !signal.aborted }
    try {
      await evaluator.evaluate(task, selected.driver, selected.request, authority, { canonicalProfilePatch: candidatePatch })
    } catch (error) { refusal = error }
  }
  checks.tamperedReadRefused = refusal instanceof EgressBlockedError && refusal.blocked === 1
    && refusal.rules.length === 1 && refusal.rules[0] === 'tool-provenance'
  checks.tamperedLiveRequests = upstream.requests.length - start === 1

  const results = Object.values(checks)
  const passed = results.filter(Boolean).length
  console.log(JSON.stringify({ passed, total: results.length, checks }, null, 2))
  if (passed !== results.length) process.exitCode = 1
} finally {
  for (const dispose of close.reverse()) dispose()
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
