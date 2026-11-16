/** Consume sanitized lineage JSONL and run labeled synthetic paired stats (not C0–C7 results). */
import type { GateOutcomeRecord } from './metrics.ts'
import { summarizeGateOutcomes, type AcceptanceSummary } from './metrics.ts'
import {
  exactMcNemarTest,
  holmBonferroniStepDown,
  pairedBootstrapConfidenceInterval,
  pairedTaskDifferences,
  type BootstrapCiOptions,
  type BootstrapConfidenceInterval,
  type HolmAdjustmentResult,
  type McNemarResult,
  type PairedTaskOutcome,
} from './stats.ts'

export const SYNTHETIC_PIPELINE_LABEL = 'synthetic-fixture-not-preregistered' as const

const FORBIDDEN_EXPORT_SUBSTRINGS = Object.freeze([
  'partitionMetrics',
  'taskBody',
  '"prompt"',
  'prompts',
  'messages',
  'transcript',
  'heldOutTrace',
  'sealedTrace',
  'sealedTraces',
  'meanP',
  'taskText',
  'toolOutput',
  'apiKey',
  'OPENROUTER',
  'sk-or-',
  'oc_sk_',
  '"seeds"',
  'auditRecord',
  'heldOut',
  'heldIn',
  'sealedDecision',
] as const)

export type LineageExportCandidateRecord = {
  readonly kind: 'candidate'
  readonly sequence: number
  readonly digest: string
  readonly decision: string
  readonly reasonCodes: readonly string[]
  readonly roundId?: string
  readonly candidateId?: string
  readonly diffDigest?: string
  readonly gateVersion?: string
}

export type LineageExportMarkRecord = {
  readonly kind: 'verification-mark'
  readonly sequence: number
  readonly digest: string
  readonly artifactDigest?: string
  readonly metricsDigest?: string
  readonly ledgerSequence?: number
}

export type LineageExportRecord = LineageExportCandidateRecord | LineageExportMarkRecord

export interface ConsumedLineageExport {
  readonly records: readonly LineageExportRecord[]
  readonly candidates: readonly LineageExportCandidateRecord[]
  readonly marks: readonly LineageExportMarkRecord[]
  readonly gateOutcomes: readonly GateOutcomeRecord[]
  readonly gateSummary: AcceptanceSummary
  readonly forbiddenHits: readonly string[]
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('lineage-export-invalid-record')
  }
  return value as Record<string, unknown>
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`lineage-export-invalid-field:${field}`)
  return value
}

function asNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`lineage-export-invalid-field:${field}`)
  return value
}

function parseRecord(value: unknown): LineageExportRecord {
  const row = asRecord(value)
  const kind = asString(row.kind, 'kind')
  if (kind === 'candidate') {
    const reasonCodes = Array.isArray(row.reasonCodes)
      ? Object.freeze(row.reasonCodes.map((code, index) => asString(code, `reasonCodes.${index}`)))
      : Object.freeze([] as string[])
    return Object.freeze({
      kind: 'candidate',
      sequence: asNumber(row.sequence, 'sequence'),
      digest: asString(row.digest, 'digest'),
      decision: asString(row.decision, 'decision'),
      reasonCodes,
      ...(typeof row.roundId === 'string' ? { roundId: row.roundId } : {}),
      ...(typeof row.candidateId === 'string' ? { candidateId: row.candidateId } : {}),
      ...(typeof row.diffDigest === 'string' ? { diffDigest: row.diffDigest } : {}),
      ...(typeof row.gateVersion === 'string' ? { gateVersion: row.gateVersion } : {}),
    })
  }
  if (kind === 'verification-mark') {
    return Object.freeze({
      kind: 'verification-mark',
      sequence: asNumber(row.sequence, 'sequence'),
      digest: asString(row.digest, 'digest'),
      ...(typeof row.artifactDigest === 'string' ? { artifactDigest: row.artifactDigest } : {}),
      ...(typeof row.metricsDigest === 'string' ? { metricsDigest: row.metricsDigest } : {}),
      ...(typeof row.ledgerSequence === 'number' ? { ledgerSequence: row.ledgerSequence } : {}),
    })
  }
  throw new Error(`lineage-export-unknown-kind:${kind}`)
}

function toGateOutcome(decision: string, reasonCodes: readonly string[]): GateOutcomeRecord {
  return Object.freeze({
    decision: decision === 'accept' ? 'accept' : 'reject',
    reasonCodes,
  })
}

/**
 * Parse product JSONL export. Does not recover held-out metrics (they are omitted by design).
 */
export function consumeSanitizedLineageJsonl(jsonl: string): ConsumedLineageExport {
  const forbiddenHits = FORBIDDEN_EXPORT_SUBSTRINGS.filter(needle => jsonl.includes(needle))
  const lines = jsonl.split(/\r?\n/).filter(line => line.trim().length > 0)
  const records = Object.freeze(lines.map(line => parseRecord(JSON.parse(line) as unknown)))
  const candidates = Object.freeze(records.filter((row): row is LineageExportCandidateRecord => row.kind === 'candidate'))
  const marks = Object.freeze(records.filter((row): row is LineageExportMarkRecord => row.kind === 'verification-mark'))
  const gateOutcomes = Object.freeze(candidates.map(row => toGateOutcome(row.decision, row.reasonCodes)))
  return Object.freeze({
    records,
    candidates,
    marks,
    gateOutcomes,
    gateSummary: summarizeGateOutcomes(gateOutcomes),
    forbiddenHits,
  })
}

export interface SyntheticPairedComparison {
  readonly id: string
  readonly pairs: readonly PairedTaskOutcome[]
}

export interface SyntheticPairedStudyInput {
  readonly label: typeof SYNTHETIC_PIPELINE_LABEL
  readonly source: 'fixture-synthetic-vectors'
  readonly notPreregistered: true
  readonly comparisons: readonly SyntheticPairedComparison[]
  readonly bootstrap: BootstrapCiOptions
}

export interface SyntheticPairedComparisonResult {
  readonly id: string
  readonly mcnemar: McNemarResult
  readonly bootstrap: BootstrapConfidenceInterval
}

export interface SyntheticPairedStudyResult {
  readonly label: typeof SYNTHETIC_PIPELINE_LABEL
  readonly source: 'fixture-synthetic-vectors'
  readonly notPreregistered: true
  readonly notC0C7: true
  readonly comparisons: readonly SyntheticPairedComparisonResult[]
  readonly holm: HolmAdjustmentResult
}

/**
 * McNemar / bootstrap / Holm on labeled synthetic pairs. Not a preregistered study result.
 */
export function evaluateSyntheticPairedStudy(input: SyntheticPairedStudyInput): SyntheticPairedStudyResult {
  if (input.label !== SYNTHETIC_PIPELINE_LABEL) throw new Error('synthetic-pipeline-label-required')
  if (input.source !== 'fixture-synthetic-vectors') throw new Error('synthetic-pipeline-source-required')
  if (input.notPreregistered !== true) throw new Error('synthetic-pipeline-must-declare-not-preregistered')
  const comparisons = Object.freeze(input.comparisons.map((row) => {
    const differences = pairedTaskDifferences(row.pairs)
    return Object.freeze({
      id: row.id,
      mcnemar: exactMcNemarTest(row.pairs),
      bootstrap: pairedBootstrapConfidenceInterval(differences, input.bootstrap),
    })
  }))
  return Object.freeze({
    label: SYNTHETIC_PIPELINE_LABEL,
    source: 'fixture-synthetic-vectors',
    notPreregistered: true,
    notC0C7: true,
    comparisons,
    holm: holmBonferroniStepDown(comparisons.map(row => row.mcnemar.pValue)),
  })
}
