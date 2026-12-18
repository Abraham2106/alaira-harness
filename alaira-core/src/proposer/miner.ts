/** FailureMiner: Din-only signatures φ=(c,q,m) and bounded evidence Bt without Dho/Dsl leakage. */
import { createHash } from 'node:crypto'
import type { HeldInFailureTrace, ProposerCampaignView } from '../tasks/index.ts'
import {
  assertProposerSafePayload,
  type PartitionMetricAggregate,
} from '../tasks/index.ts'
import { PartitionSuiteError } from '../tasks/index.ts'

export type EditableSurface = 'prompt' | 'skill' | 'tool' | 'guard' | 'verifier' | 'profile' | 'harness'

export interface FailurePhi {
  readonly c: string
  readonly q: string
  readonly m: string
}

export interface DinFailureRecord {
  readonly taskId: string
  readonly terminalCause: string
  readonly causalState: string
  readonly mechanism: string
  readonly traceFragments: readonly string[]
}

/** Check-id/detail keyword label. Not a reconstruction of the agent trajectory. */
export const FAILURE_DIAGNOSIS_BASIS =
  'first-failing-check-id-and-detail' as const

export type FailureDiagnosisClass = 'instruction' | 'tool-misuse' | 'environment' | 'unclassified'

export interface FailureDiagnosis {
  readonly class: FailureDiagnosisClass
  readonly basis: typeof FAILURE_DIAGNOSIS_BASIS
  /** Token or field that fired the rule; empty when unclassified. */
  readonly matched: string
}

export interface FailureSignatureGroup {
  readonly phi: FailurePhi
  readonly signatureKey: string
  readonly surface: EditableSurface
  readonly diagnosis: FailureDiagnosis
  /** Present (false) on environment failures: a runtime or sandbox fault that no profile change can fix. */
  readonly editable?: false
  readonly taskIds: readonly string[]
  readonly occurrences: number
  readonly boundedFragments: readonly string[]
}

export interface EvidencePackage {
  readonly heldInTaskInstructions?: readonly {
    readonly taskId: string
    readonly taskVersion: string
    readonly instruction: string
  }[]
  readonly manifestDigest?: string
  readonly heldInMetrics?: PartitionMetricAggregate
  readonly groups: readonly FailureSignatureGroup[]
}

export class FailureMinerError extends Error {
  readonly code: 'VISIBILITY_DENIED' | 'INVALID_INPUT' | 'BOUND_EXCEEDED'
  constructor(code: FailureMinerError['code'], message: string) {
    super(message)
    this.name = 'FailureMinerError'
    this.code = code
  }
}

const MAX_GROUPS = 32
const MAX_TASK_IDS_PER_GROUP = 16
const MAX_FRAGMENTS_PER_GROUP = 8
const MAX_FRAGMENT_CHARS = 160
const MAX_TOTAL_JSON_BYTES = 16_384

const FORBIDDEN_BT_SUBSTRINGS = [
  'heldOutTasks',
  'heldOutTraces',
  'sealedTasks',
  'sealedPartition',
  'D_ho',
  'D_hl',
  'D_sl',
  'dsl:',
  'dho:',
] as const

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`
}

export function signatureKey(phi: FailurePhi): string {
  return createHash('sha256').update(stableStringify(phi), 'utf8').digest('hex')
}

function boundFragment(text: string): string {
  const trimmed = text.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= MAX_FRAGMENT_CHARS) return trimmed
  return `${trimmed.slice(0, MAX_FRAGMENT_CHARS - 1)}…`
}

const ENVIRONMENT_TOKENS = [
  'docker', 'timed out', 'killed', 'enoent', 'eacces', 'spawn',
  'evaluation runner', 'missing image', 'git executable',
] as const
const TOOL_MISUSE_TOKENS = [
  'write_file', 'read_file', 'run_isolated', 'tool invocation', 'wrong tool',
  'tool argument', 'tool path',
] as const
const INSTRUCTION_TOKENS = [
  'task instruction', 'required greeting', 'required phrase', 'expected text',
  'prompt omitted', 'instruction omitted',
] as const

function haystackFromTrace(trace: HeldInFailureTrace): string {
  const failing = trace.checks.find(check => check.status === 'fail' || check.status === 'error')
  return `${failing?.id ?? ''} ${failing?.detail ?? ''} ${trace.detail ?? ''}`.toLowerCase()
}

function matchToken(haystack: string, tokens: readonly string[]): string | undefined {
  return tokens.find(token => haystack.includes(token))
}

/**
 * Label a held-in verifier trace from the first failing check id and detail.
 * This is not causal reconstruction of the agent trajectory.
 */
export function classifyHeldInFailureTrace(trace: HeldInFailureTrace): FailureDiagnosis {
  const haystack = haystackFromTrace(trace)
  const env = matchToken(haystack, ENVIRONMENT_TOKENS)
  if (env) {
    return { class: 'environment', basis: FAILURE_DIAGNOSIS_BASIS, matched: env }
  }
  const tool = matchToken(haystack, TOOL_MISUSE_TOKENS)
  if (tool) {
    return { class: 'tool-misuse', basis: FAILURE_DIAGNOSIS_BASIS, matched: tool }
  }
  const instruction = matchToken(haystack, INSTRUCTION_TOKENS)
  if (instruction) {
    return { class: 'instruction', basis: FAILURE_DIAGNOSIS_BASIS, matched: instruction }
  }
  return { class: 'unclassified', basis: FAILURE_DIAGNOSIS_BASIS, matched: '' }
}

export function classifyDinFailure(record: DinFailureRecord): FailureDiagnosis {
  // Answer heads are agent prose and may mention tools; the closure mode is the stronger signal.
  if (record.causalState === CLOSED_WITH_PROGRESS_TEXT_STATE) {
    return { class: 'instruction', basis: FAILURE_DIAGNOSIS_BASIS, matched: 'closed-with-progress-text' }
  }
  const haystack = `${record.terminalCause} ${record.causalState} ${record.mechanism} ${record.traceFragments.join(' ')}`.toLowerCase()
  const env = matchToken(haystack, ENVIRONMENT_TOKENS)
  if (env) return { class: 'environment', basis: FAILURE_DIAGNOSIS_BASIS, matched: env }
  const tool = matchToken(haystack, TOOL_MISUSE_TOKENS)
  if (tool) return { class: 'tool-misuse', basis: FAILURE_DIAGNOSIS_BASIS, matched: tool }
  if (record.mechanism === 'tool-invocation' || haystack.includes('tool')) {
    return { class: 'tool-misuse', basis: FAILURE_DIAGNOSIS_BASIS, matched: record.mechanism === 'tool-invocation' ? 'tool-invocation' : 'tool' }
  }
  const instruction = matchToken(haystack, INSTRUCTION_TOKENS)
  if (instruction) return { class: 'instruction', basis: FAILURE_DIAGNOSIS_BASIS, matched: instruction }
  if (record.mechanism === 'prompt-section' || haystack.includes('prompt')) {
    return { class: 'instruction', basis: FAILURE_DIAGNOSIS_BASIS, matched: 'prompt-section' }
  }
  return { class: 'unclassified', basis: FAILURE_DIAGNOSIS_BASIS, matched: '' }
}

/** Reference traces: same generic verifier:output type, different check details. */
export const REFERENCE_HELD_IN_FAILURES: Readonly<Record<'instruction' | 'toolMisuse' | 'environment', HeldInFailureTrace>> = {
  instruction: {
    taskId: 'din-instruction-greeting',
    taskVersion: '1.0.0',
    repetition: 1,
    status: 'fail',
    detail: 'held-in greeting task',
    checks: [{
      id: 'verifier:output',
      status: 'fail',
      detail: 'missing required greeting from task instruction: Hello, Alaira!',
    }],
  },
  toolMisuse: {
    taskId: 'din-tool-write',
    taskVersion: '1.0.0',
    repetition: 1,
    status: 'fail',
    detail: 'held-in files task',
    checks: [{
      id: 'verifier:output',
      status: 'fail',
      detail: 'tool write_file called with path outside the evaluation worktree',
    }],
  },
  environment: {
    taskId: 'din-env-docker',
    taskVersion: '1.0.0',
    repetition: 1,
    status: 'fail',
    detail: 'held-in files task',
    checks: [{
      id: 'verifier:output',
      status: 'fail',
      detail: 'docker evaluation runner timed out before producing an artifact',
    }],
  },
}

function inferMechanism(trace: HeldInFailureTrace, explicit?: string): string {
  if (explicit && explicit.length > 0) return explicit
  const diagnosis = classifyHeldInFailureTrace(trace)
  if (diagnosis.class === 'environment') return 'environment-runtime'
  if (diagnosis.class === 'tool-misuse') return 'tool-invocation'
  if (diagnosis.class === 'instruction') return 'prompt-section'
  const joined = trace.checks.map(check => check.id).join(' ')
  const lower = `${joined} ${trace.detail ?? ''}`.toLowerCase()
  if (lower.includes('tool')) return 'tool-invocation'
  if (lower.includes('guard')) return 'guard-hook'
  if (lower.includes('verifier')) return 'verifier-check'
  if (lower.includes('skill')) return 'skill-overlay'
  if (lower.includes('profile')) return 'profile-overlay'
  if (lower.includes('prompt')) return 'prompt-section'
  return 'unknown'
}

function inferSurface(mechanism: string): EditableSurface {
  const lower = mechanism.toLowerCase()
  if (lower.includes('environment')) return 'prompt'
  if (lower.includes('prompt')) return 'prompt'
  if (lower.includes('skill')) return 'skill'
  if (lower.includes('tool')) return 'tool'
  if (lower.includes('guard')) return 'guard'
  if (lower.includes('verifier')) return 'verifier'
  if (lower.includes('profile')) return 'profile'
  return 'prompt'
}

/** Final message without tool calls that was not JSON: DSH ended the turn on the agent's narration. */
export const CLOSED_WITH_PROGRESS_TEXT_STATE =
  'closed-with-progress-text: the turn ended on a prose message instead of the requested JSON' as const

function extractPhi(trace: HeldInFailureTrace): FailurePhi {
  if (trace.closureFailure === 'closed-with-progress-text') {
    const failing = trace.checks.find(check => check.status === 'fail' || check.status === 'error')
    return Object.freeze({ c: failing?.id ?? trace.status, q: CLOSED_WITH_PROGRESS_TEXT_STATE, m: 'prompt-section' })
  }
  const failing = trace.checks.find(check => check.status === 'fail' || check.status === 'error')
  const c = failing?.id ?? trace.status
  const q = failing?.detail ?? trace.detail ?? trace.status
  const m = inferMechanism(trace)
  return Object.freeze({ c, q, m })
}

/** Bounded answer shape for an invalid held-in answer: reason, flags and the first characters. */
function answerFragments(trace: HeldInFailureTrace): string[] {
  if (trace.reason === undefined || trace.answer === undefined) return []
  const { answer } = trace
  return [
    boundFragment(`answer:${trace.closureFailure ?? trace.reason} startsWithBrace=${answer.startsWithBrace} fenced=${answer.fenced} length=${answer.length}`),
    boundFragment(`answerHead:${answer.head}`),
  ]
}

function heldInTraceToDin(trace: HeldInFailureTrace): DinFailureRecord {
  const phi = extractPhi(trace)
  const fragments = [...answerFragments(trace), ...trace.checks
    .filter(check => check.detail || check.status !== 'pass')
    .map(check => boundFragment(`${check.id}:${check.status}:${check.detail ?? ''}`))]
    .slice(0, MAX_FRAGMENTS_PER_GROUP)
  return Object.freeze({
    taskId: trace.taskId,
    terminalCause: phi.c,
    causalState: phi.q,
    mechanism: phi.m,
    traceFragments: Object.freeze(fragments),
  })
}

function dinRecordToPhi(record: DinFailureRecord): FailurePhi {
  return Object.freeze({
    c: record.terminalCause,
    q: record.causalState,
    m: record.mechanism,
  })
}

function rejectForbiddenFields(value: unknown): void {
  try {
    assertProposerSafePayload(value)
  }
  catch (error) {
    if (error instanceof PartitionSuiteError) {
      throw new FailureMinerError('VISIBILITY_DENIED', error.message)
    }
    throw error
  }
}

function assertNoHeldOutOrSealedIds(bt: EvidencePackage, forbiddenTaskIds: ReadonlySet<string>): void {
  const serialized = stableStringify(bt)
  for (const marker of FORBIDDEN_BT_SUBSTRINGS) {
    if (serialized.includes(marker)) {
      throw new FailureMinerError('VISIBILITY_DENIED', `Evidence package references forbidden marker: ${marker}`)
    }
  }
  for (const taskId of forbiddenTaskIds) {
    if (serialized.includes(taskId)) {
      throw new FailureMinerError('VISIBILITY_DENIED', `Evidence package contains held-out or sealed task id: ${taskId}`)
    }
  }
  if (serialized.length > MAX_TOTAL_JSON_BYTES) {
    throw new FailureMinerError('BOUND_EXCEEDED', 'Evidence package exceeds bounded serialization limit')
  }
}

export function normalizeDinFailures(input: ProposerCampaignView | readonly DinFailureRecord[]): {
  readonly failures: readonly DinFailureRecord[]
  readonly heldInMetrics?: PartitionMetricAggregate
} {
  rejectForbiddenFields(input)
  if (Array.isArray(input)) {
    for (const record of input) {
      if (!record || typeof record !== 'object') {
        throw new FailureMinerError('INVALID_INPUT', 'Din failure list entries must be objects')
      }
      const { taskId, terminalCause, causalState, mechanism, traceFragments } = record as DinFailureRecord
      if (typeof taskId !== 'string' || typeof terminalCause !== 'string' || typeof causalState !== 'string' || typeof mechanism !== 'string') {
        throw new FailureMinerError('INVALID_INPUT', 'Din failure record missing required fields')
      }
      if (!Array.isArray(traceFragments)) {
        throw new FailureMinerError('INVALID_INPUT', 'traceFragments must be an array')
      }
    }
    return { failures: input }
  }
  const view = input as ProposerCampaignView
  const failures = view.heldIn.failureTraces.map(heldInTraceToDin)
  return { failures, heldInMetrics: view.heldIn.metrics }
}

export interface MineFailuresOptions {
  readonly forbiddenTaskIds?: readonly string[]
  readonly manifestDigest?: string
}

/** Group Din failures by φ=(c,q,m) and emit bounded evidence Bt. */
export function mineFailures(
  input: ProposerCampaignView | readonly DinFailureRecord[],
  options: MineFailuresOptions = {},
): EvidencePackage {
  const { failures, heldInMetrics } = normalizeDinFailures(input)
  const forbidden = new Set(options.forbiddenTaskIds ?? [])
  const buckets = new Map<string, {
    phi: FailurePhi
    surface: EditableSurface
    diagnosis: FailureDiagnosis
    taskIds: string[]
    occurrences: number
    fragments: string[]
  }>()

  for (const record of failures) {
    if (forbidden.has(record.taskId)) {
      throw new FailureMinerError('VISIBILITY_DENIED', `Din input references forbidden task id: ${record.taskId}`)
    }
    const phi = dinRecordToPhi(record)
    const key = signatureKey(phi)
    const surface = inferSurface(record.mechanism)
    const diagnosis = classifyDinFailure(record)
    const existing = buckets.get(key)
    const bounded = record.traceFragments.map(boundFragment).slice(0, MAX_FRAGMENTS_PER_GROUP)
    if (existing) {
      existing.occurrences++
      if (!existing.taskIds.includes(record.taskId) && existing.taskIds.length < MAX_TASK_IDS_PER_GROUP) {
        existing.taskIds.push(record.taskId)
      }
      for (const fragment of bounded) {
        if (existing.fragments.length >= MAX_FRAGMENTS_PER_GROUP) break
        if (!existing.fragments.includes(fragment)) existing.fragments.push(fragment)
      }
    }
    else {
      if (buckets.size >= MAX_GROUPS) {
        throw new FailureMinerError('BOUND_EXCEEDED', 'Too many distinct failure signatures in one round')
      }
      buckets.set(key, {
        phi,
        surface,
        diagnosis,
        taskIds: [record.taskId],
        occurrences: 1,
        fragments: [...bounded],
      })
    }
  }

  const groups = [...buckets.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, bucket]) => Object.freeze({
      phi: bucket.phi,
      signatureKey: signatureKey(bucket.phi),
      surface: bucket.surface,
      diagnosis: bucket.diagnosis,
      ...(bucket.diagnosis.class === 'environment' ? { editable: false as const } : {}),
      taskIds: Object.freeze([...bucket.taskIds]),
      occurrences: bucket.occurrences,
      boundedFragments: Object.freeze([...bucket.fragments]),
    }))

  const bt = Object.freeze({
    ...(options.manifestDigest !== undefined ? { manifestDigest: options.manifestDigest } : {}),
    ...(heldInMetrics !== undefined ? { heldInMetrics } : {}),
    ...(!Array.isArray(input) ? { heldInTaskInstructions: Object.freeze(
      (input as ProposerCampaignView).heldIn.failureTraces
        .flatMap(trace => trace.taskInstruction === undefined || trace.taskInstruction.length === 0
          ? []
          : [{ taskId: trace.taskId, taskVersion: trace.taskVersion, instruction: trace.taskInstruction }])
        .filter((trace, index, traces) =>
          traces.findIndex(other => other.taskId === trace.taskId && other.taskVersion === trace.taskVersion) === index)
        .slice(0, 8)
        .map(trace => Object.freeze({ ...trace, instruction: trace.instruction.slice(0, 512) })),
    ) } : {}),
    groups: Object.freeze(groups),
  }) satisfies EvidencePackage

  assertNoHeldOutOrSealedIds(bt, forbidden)
  return bt
}
