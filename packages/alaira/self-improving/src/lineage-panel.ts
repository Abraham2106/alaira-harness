/** Read-only UI projection over self-improving lineage APIs (no sealed partition payloads). */
import { createHash } from 'node:crypto'
import type { ExperimentLedger } from '@deepseek-ai/dsh-alaira-experiment-ledger'
import type { ActiveHarnessPointer } from '@deepseek-ai/dsh-alaira-userland'
import {
  getActiveProfile,
  getMarks,
  listRounds,
  type ActiveProfileLineageView,
  type MarkLineageView,
  type RoundLineageView,
} from './loop.ts'

export interface SelfImprovingLineagePanel {
  readonly rounds: readonly RoundLineageView[]
  readonly activeProfile: ActiveProfileLineageView | null
  readonly marks: readonly MarkLineageView[]
}

/**
 * Payload tokens that must not appear as keys or in serialized values outside
 * allowlisted reason codes such as `dsl-checkpoint-regression`.
 */
export const LINEAGE_PANEL_FORBIDDEN_SUBSTRINGS = Object.freeze([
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
  'dsl',
  'Dsl',
] as const)

const FORBIDDEN_KEYS = new Set([
  'partitionMetrics',
  'taskBody',
  'prompt',
  'prompts',
  'messages',
  'transcript',
  'heldOutTrace',
  'sealedTrace',
  'sealedTraces',
  'meanP',
  'taskText',
  'toolOutput',
  'dsl',
  'Dsl',
  'dho',
  'Dho',
  'seeds',
  'sealedDecision',
  'auditRecord',
  'heldIn',
  'heldOut',
])

export type LineageExportCandidateLine = {
  readonly kind: 'candidate'
  readonly sequence: number
  readonly at: string
  readonly previous: string
  readonly digest: string
  readonly roundId: string
  readonly candidateId: string
  readonly diffDigest: string
  readonly decision: string
  readonly reasonCodes: readonly string[]
  readonly gateVersion: string
  readonly driverVersion: string
  readonly driverFingerprint: string
  readonly fromProfileDigest?: string
  readonly toProfileDigest?: string
  readonly toMarkDigest?: string
}

export type LineageExportMarkLine = {
  readonly kind: 'verification-mark'
  readonly sequence: number
  readonly at: string
  readonly previous: string
  readonly digest: string
  readonly artifactDigest: string
  readonly gateVersion: string
  readonly suiteDigest: string
  readonly metricsDigest: string
  readonly ledgerSequence: number
}

export type LineageExportLine = LineageExportCandidateLine | LineageExportMarkLine

export interface SelfImprovingLineageJsonl {
  readonly jsonl: string
  readonly records: number
  readonly sha256: string
}

export function projectSelfImprovingLineagePanel(
  ledger: ExperimentLedger,
  pointer: ActiveHarnessPointer,
): SelfImprovingLineagePanel {
  const panel: SelfImprovingLineagePanel = Object.freeze({
    rounds: Object.freeze(listRounds(ledger).map(row => Object.freeze({ ...row, reasonCodes: Object.freeze([...row.reasonCodes]) }))),
    activeProfile: getActiveProfile(pointer),
    marks: Object.freeze(getMarks(ledger).map(row => Object.freeze({ ...row }))),
  })
  assertSelfImprovingLineagePanelSanitized(panel)
  return panel
}

/**
 * Reject leaked evaluation payloads while keeping recorded gate reason codes.
 * @param panel Projected lineage panel.
 */
export function assertSelfImprovingLineagePanelSanitized(panel: SelfImprovingLineagePanel): void {
  assertNoForbiddenKeys(panel)
  const json = JSON.stringify(lineagePanelScanDocument(panel))
  for (const needle of LINEAGE_PANEL_FORBIDDEN_SUBSTRINGS) {
    if (json.includes(needle)) throw new Error(`Lineage panel leaked forbidden field: ${needle}`)
  }
}

function lineagePanelScanDocument(panel: SelfImprovingLineagePanel): unknown {
  return {
    rounds: panel.rounds.map(row => ({
      roundId: row.roundId,
      roundNumber: row.roundNumber,
      decision: row.decision,
      candidateId: row.candidateId,
      diffDigest: row.diffDigest,
    })),
    activeProfile: panel.activeProfile,
    marks: panel.marks,
  }
}

function assertNoForbiddenKeys(value: unknown): void {
  if (value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) assertNoForbiddenKeys(item)
    return
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) throw new Error(`Lineage panel leaked forbidden field: ${key}`)
    assertNoForbiddenKeys(nested)
  }
}

function lineageExportScanDocument(lines: readonly LineageExportLine[]): unknown {
  return lines.map((line) => {
    if (line.kind !== 'candidate') return line
    const { reasonCodes, ...rest } = line
    void reasonCodes
    return rest
  })
}

/**
 * Project ledger records for Web/JSONL export: chain identity and decisions only.
 * Omits partition metrics, seeds, audit envelopes, and sealed comparison payloads.
 */
export function projectSelfImprovingLineageExport(ledger: ExperimentLedger): readonly LineageExportLine[] {
  const lines: LineageExportLine[] = []
  for (const record of ledger.read()) {
    if (record.payload.kind === 'candidate') {
      const entry = record.payload.entry
      const transition = entry.transition
      lines.push(Object.freeze({
        kind: 'candidate',
        sequence: record.sequence,
        at: record.at,
        previous: record.previous,
        digest: record.digest,
        roundId: entry.roundId,
        candidateId: entry.candidateId,
        diffDigest: entry.diffDigest,
        decision: entry.decision,
        reasonCodes: Object.freeze([...entry.reasonCodes]),
        gateVersion: entry.gateVersion,
        driverVersion: entry.driverVersion,
        driverFingerprint: entry.driverFingerprint,
        ...(transition === undefined ? {} : {
          fromProfileDigest: transition.fromProfileDigest,
          toProfileDigest: transition.toProfileDigest,
          ...(transition.toMarkDigest === undefined ? {} : { toMarkDigest: transition.toMarkDigest }),
        }),
      }))
      continue
    }
    const mark = record.payload.mark
    lines.push(Object.freeze({
      kind: 'verification-mark',
      sequence: record.sequence,
      at: record.at,
      previous: record.previous,
      digest: record.digest,
      artifactDigest: mark.artifactDigest,
      gateVersion: mark.gateVersion,
      suiteDigest: mark.suiteDigest,
      metricsDigest: mark.metricsDigest,
      ledgerSequence: mark.ledgerSequence,
    }))
  }
  const projected = Object.freeze(lines)
  assertSelfImprovingLineageExportSanitized(projected)
  return projected
}

/** Reject leaked evaluation payloads in an export projection. */
export function assertSelfImprovingLineageExportSanitized(lines: readonly LineageExportLine[]): void {
  assertNoForbiddenKeys(lines)
  const json = JSON.stringify(lineageExportScanDocument(lines))
  for (const needle of LINEAGE_PANEL_FORBIDDEN_SUBSTRINGS) {
    if (json.includes(needle)) throw new Error(`Lineage export leaked forbidden field: ${needle}`)
  }
}

/** Canonical JSONL bytes and checksum for a sanitized lineage export. */
export function serializeSelfImprovingLineageJsonl(lines: readonly LineageExportLine[]): SelfImprovingLineageJsonl {
  assertSelfImprovingLineageExportSanitized(lines)
  const jsonl = lines.map(line => `${JSON.stringify(line)}\n`).join('')
  return Object.freeze({
    jsonl,
    records: lines.length,
    sha256: createHash('sha256').update(jsonl).digest('hex'),
  })
}
