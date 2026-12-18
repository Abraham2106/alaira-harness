/** MOCK: scripted evaluator port and constructed answers; no model, runtime or network. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { campaignCatalog } from '../fixtures/eval-tasks.ts'
import { expect, it, onTestFinished } from '../harness.ts'
import { classifyClosureFailure, classifyInvalidJsonAnswer, summarizeFinalAnswer, FINAL_ANSWER_HEAD_CHARS } from '../../src/evals/classify.ts'
import { CLOSED_WITH_PROGRESS_TEXT_STATE, mineFailures } from '../../src/proposer/miner.ts'
import { CampaignEvaluator } from '../../src/tasks/campaign-evaluator.ts'
import { CampaignEvidenceStore, type CampaignEvidenceKey } from '../../src/tasks/campaign-evidence.ts'
import { splitTaskCatalog } from '../../src/tasks/partitions.ts'
import type {
  EvaluationRequestPort, ModelDriverPort, TaskEvaluationResultPort, TaskEvaluatorPort, TurnClosureEvidence,
} from '../../src/tasks/ports.ts'
import { evaluateTask } from '../../src/tasks/runner.ts'

const audit = { read: async () => [] }
const authority = () => ({ signal: new AbortController().signal, alive: () => true })
const request: EvaluationRequestPort = { provider: 'local', model: 'fixture-model', temperature: 0, maxTokens: 256 }
const driver: ModelDriverPort = {
  metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative', implementation: { name: 'fixture', version: '1' } },
}
const PROGRESS = 'Now let me check the remaining files to verify the summary before I produce the final JSON answer for the task. '
  + 'Reading src/index.ts next.'

function closure(requestedTools: boolean | null, finishReason: TurnClosureEvidence['lastGeneration']['finishReason'] = 'stop'): TurnClosureEvidence {
  return {
    lastGeneration: { finishReason, requestedTools, requestedToolCount: requestedTools === null ? null : requestedTools ? 1 : 0 },
    turnEnd: { reason: 'completed', status: null }, artifactMessageIndex: 2, laterAssistantMessageOrGeneration: false,
  }
}

it('summarizes a final answer within a fixed bound', () => {
  const summary = summarizeFinalAnswer(`  ${'é'.repeat(300)}`)
  expect(Array.from(summary.head)).toHaveLength(FINAL_ANSWER_HEAD_CHARS)
  expect(summary).toMatchObject({ length: 302, startsWithBrace: false, fenced: false })
  expect(summarizeFinalAnswer('\n{"ok":1')).toMatchObject({ startsWithBrace: true, fenced: false, head: '{"ok":1' })
  expect(summarizeFinalAnswer('```json\n{}\n```')).toMatchObject({ startsWithBrace: false, fenced: true })
})

it('tags only invalid prose answers whose last generation stopped without tools', async () => {
  const definition = campaignCatalog.list().find(task => task.manifest.modality === 'text')!
  const raw = await evaluateTask(definition, { text: PROGRESS })
  const invalid = classifyInvalidJsonAnswer(raw)
  expect(invalid).toBe('invalid-answer')
  const prose = summarizeFinalAnswer(PROGRESS)
  expect(classifyClosureFailure(invalid, closure(false), prose)).toBe('closed-with-progress-text')
  expect(classifyClosureFailure(invalid, closure(true), prose)).toBeUndefined()
  expect(classifyClosureFailure(invalid, closure(null), prose)).toBeUndefined()
  expect(classifyClosureFailure(invalid, closure(false, 'max-tokens'), prose)).toBeUndefined()
  expect(classifyClosureFailure(invalid, closure(false), summarizeFinalAnswer('{"truncated'))).toBeUndefined()
  expect(classifyClosureFailure(invalid, closure(false), summarizeFinalAnswer('```json\n{}'))).toBeUndefined()
  expect(classifyClosureFailure(invalid, undefined, prose)).toBeUndefined()
  expect(classifyClosureFailure(invalid, closure(false), undefined)).toBeUndefined()
  expect(classifyClosureFailure(undefined, closure(false), prose)).toBeUndefined()
})

function scripted(requestedTools: boolean): TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort> {
  return {
    fingerprint: () => 'scripted-closure-failure',
    async evaluate(definition): Promise<TaskEvaluationResultPort> {
      return {
        cost: { unit: 'tokens', total: 10, modelCalls: 1, complete: true }, usage: { inputTokens: 6, outputTokens: 4 }, executionComplete: true,
        verification: await evaluateTask(definition, { text: PROGRESS }),
        closure: closure(requestedTools), finalAnswer: summarizeFinalAnswer(PROGRESS),
      }
    },
  }
}

it('records the closure mode in held-in traces and evidence, and shows a bounded summary to the proposer', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'closure-failure' })
  const dir = mkdtempSync(join(tmpdir(), 'alaira-closure-'))
  const store = new CampaignEvidenceStore(join(dir, 'evidence.sqlite'))
  onTestFinished(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const evidence = { store, evaluationId: 'closure-eval', profileDigest: 'c'.repeat(64) }
  const result = await new CampaignEvaluator(campaignCatalog, scripted(false), audit, { split, repetitions: 1, outcomeProtocol: 'v2', evidence })
    .evaluateHeldPartitions(driver, request, authority())
  const traces = result.heldIn.failureTraces ?? []
  expect(traces.length).toBe(split.heldIn.tasks.length)
  for (const trace of traces) {
    expect(trace).toMatchObject({ reason: 'invalid-answer', closureFailure: 'closed-with-progress-text', answer: { startsWithBrace: false, fenced: false } })
    expect(trace.answer!.head.length).toBeLessThanOrEqual(FINAL_ANSWER_HEAD_CHARS)
  }
  const rows = store.read('closure-eval')
  expect(rows.length).toBe((split.heldIn.tasks.length + split.heldOut.tasks.length))
  for (const row of rows) {
    expect(row.invalidAnswer).toMatchObject({ reason: 'invalid-answer', closureFailure: 'closed-with-progress-text' })
    // Evidence stays content-free: no answer text is persisted.
    expect(JSON.stringify(row)).not.toContain('Now let me check')
  }

  const heldOutIds = split.heldOut.tasks.map(task => task.id)
  const bt = mineFailures({ heldIn: { metrics: result.heldIn.metrics, failureTraces: traces } }, { forbiddenTaskIds: heldOutIds })
  expect(bt.groups).toHaveLength(1)
  const [group] = bt.groups
  expect(group!.phi).toEqual({ c: 'json.parse', q: CLOSED_WITH_PROGRESS_TEXT_STATE, m: 'prompt-section' })
  expect(group!.surface).toBe('prompt')
  expect(group!.diagnosis).toMatchObject({ class: 'instruction', matched: 'closed-with-progress-text' })
  expect(group!.boundedFragments[0]).toBe(`answer:closed-with-progress-text startsWithBrace=false fenced=false length=${PROGRESS.length}`)
  expect(group!.boundedFragments[1]).toBe(`answerHead:${PROGRESS.slice(0, FINAL_ANSWER_HEAD_CHARS).trim()}`)
  expect(group!.boundedFragments.every(fragment => fragment.length <= 160)).toBe(true)
  expect(JSON.stringify(bt)).not.toContain('Reading src/index.ts')
})

it('keeps a plain invalid answer when the last generation still requested tools, and v1 unchanged', async () => {
  const split = splitTaskCatalog(campaignCatalog, { seed: 'closure-failure' })
  const tools = await new CampaignEvaluator(campaignCatalog, scripted(true), audit, { split, repetitions: 1, outcomeProtocol: 'v2' })
    .evaluateHeldPartitions(driver, request, authority())
  const [trace] = tools.heldIn.failureTraces ?? []
  expect(trace).toMatchObject({ reason: 'invalid-answer', answer: { startsWithBrace: false } })
  expect(trace!.closureFailure).toBeUndefined()
  const group = mineFailures({ heldIn: { metrics: tools.heldIn.metrics, failureTraces: tools.heldIn.failureTraces ?? [] } }).groups[0]!
  expect(group.phi.q).not.toBe(CLOSED_WITH_PROGRESS_TEXT_STATE)
  expect(group.boundedFragments[0]).toContain('answer:invalid-answer startsWithBrace=false')

  const v1 = await new CampaignEvaluator(campaignCatalog, scripted(false), audit, { split, repetitions: 1 })
    .evaluateHeldPartitions(driver, request, authority())
  const [legacy] = v1.heldIn.failureTraces ?? []
  expect(legacy!.reason).toBeUndefined()
  expect(legacy!.closureFailure).toBeUndefined()
  expect(legacy!.answer).toBeUndefined()
})

it('reads evidence rows written before the closure mode existed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-closure-legacy-'))
  const store = new CampaignEvidenceStore(join(dir, 'evidence.sqlite'))
  onTestFinished(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const key: CampaignEvidenceKey = {
    evaluationId: 'legacy', partition: 'heldIn', taskId: 'legacy-task', taskVersion: '1.0.0', repetition: 1, seed: null,
    profileDigest: 'd'.repeat(64), comparison: { planDigest: 'e'.repeat(64), modelDigest: 'f'.repeat(64), evaluatorDigest: '1'.repeat(64) },
  }
  const rawVerification = {
    taskId: 'legacy-task', taskVersion: '1.0.0', manifestHash: 'a'.repeat(64), inputHash: 'b'.repeat(64), artifactHash: 'c'.repeat(64),
    evidenceKind: 'synthetic' as const, baseline: false as const, status: 'error' as const, detail: null,
    checks: [{ id: 'json.parse', status: 'error' as const, detail: 'Candidate text is not valid JSON' }], metric: null, metricValue: null,
  }
  store.reserve(key)
  store.settle(key, { status: 'fail', cost: { unit: 'tokens', total: 0, modelCalls: 0, complete: true },
    invalidAnswer: { reason: 'invalid-answer', rawVerification } })
  const [row] = store.read('legacy')
  expect(row!.invalidAnswer).toMatchObject({ reason: 'invalid-answer' })
  expect(row!.invalidAnswer!.closureFailure).toBeUndefined()
})
