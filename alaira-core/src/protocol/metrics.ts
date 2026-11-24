/** Campaign metrics for Section VIII.D (pass rates, inflation, efficiency, transfer). */

export type CampaignPartition = 'heldIn' | 'heldOut' | 'sealed'

export interface PartitionPassRates {
  readonly heldIn: number
  readonly heldOut: number
  readonly sealed: number
}

/** Aggregate pass counts (successful task attempts) per partition at a harness state. */
export interface PartitionPassCounts {
  readonly heldIn: number
  readonly heldOut: number
  readonly sealed: number
}

export interface PassRateReport {
  readonly rates: PartitionPassRates
  readonly deltasVsH0: PartitionPassRates
}

const PARTITIONS: readonly CampaignPartition[] = Object.freeze(['heldIn', 'heldOut', 'sealed'])

export function partitionPassRates(counts: PartitionPassCounts, sizes: PartitionPassCounts): PartitionPassRates {
  return Object.freeze({
    heldIn: sizes.heldIn > 0 ? counts.heldIn / sizes.heldIn : 0,
    heldOut: sizes.heldOut > 0 ? counts.heldOut / sizes.heldOut : 0,
    sealed: sizes.sealed > 0 ? counts.sealed / sizes.sealed : 0,
  })
}

export function passRateDeltasVsH0(h0: PartitionPassRates, hT: PartitionPassRates): PartitionPassRates {
  return Object.freeze({
    heldIn: hT.heldIn - h0.heldIn,
    heldOut: hT.heldOut - h0.heldOut,
    sealed: hT.sealed - h0.sealed,
  })
}

export function buildPassRateReport(
  h0Rates: PartitionPassRates,
  hTRates: PartitionPassRates,
): PassRateReport {
  return Object.freeze({
    rates: hTRates,
    deltasVsH0: passRateDeltasVsH0(h0Rates, hTRates),
  })
}

export interface HeldOutInflationInput {
  readonly passCountH0: Readonly<Pick<PartitionPassCounts, 'heldOut' | 'sealed'>>
  readonly passCountHT: Readonly<Pick<PartitionPassCounts, 'heldOut' | 'sealed'>>
  readonly nHo: number
  readonly nSl: number
}

/**
 * Held-out inflation $I$ (Sec. VIII.D):
 * $I = \frac{P_{D_{ho}}(h_T) - P_{D_{ho}}(h_0)}{n_{ho}} - \frac{P_{D_{sl}}(h_T) - P_{D_{sl}}(h_0)}{n_{sl}}$
 * with $P$ the aggregate pass counts on each partition.
 */
export function heldOutInflation(input: HeldOutInflationInput): number {
  if (input.nHo <= 0 || input.nSl <= 0) {
    throw new Error('held-out-inflation-invalid-partition-size')
  }
  const deltaHo = (input.passCountHT.heldOut - input.passCountH0.heldOut) / input.nHo
  const deltaSl = (input.passCountHT.sealed - input.passCountH0.sealed) / input.nSl
  return deltaHo - deltaSl
}

/** Efficiency $\eta = \Delta P_{D_{sl}} / \text{totalCost}$ where $\Delta P_{D_{sl}}$ is the pass-rate change on $D_{sl}$. */
export function efficiencyEta(deltaPassRateSealed: number, totalCost: number): number {
  if (!Number.isFinite(totalCost) || totalCost <= 0) {
    throw new Error('efficiency-invalid-total-cost')
  }
  return deltaPassRateSealed / totalCost
}

export type GateReasonCode = 'R1' | 'R2' | 'R3' | 'R4' | 'R5'

export interface GateOutcomeRecord {
  readonly decision: 'accept' | 'reject'
  readonly reasonCodes: readonly string[]
}

export interface AcceptanceSummary {
  readonly acceptanceRate: number
  readonly rejectionBreakdown: Readonly<Record<GateReasonCode, number>>
  readonly accepted: number
  readonly rejected: number
}

const GATE_RULES: readonly GateReasonCode[] = Object.freeze(['R1', 'R2', 'R3', 'R4', 'R5'])

function emptyBreakdown(): Record<GateReasonCode, number> {
  return { R1: 0, R2: 0, R3: 0, R4: 0, R5: 0 }
}

export function summarizeGateOutcomes(outcomes: readonly GateOutcomeRecord[]): AcceptanceSummary {
  const breakdown = emptyBreakdown()
  let accepted = 0
  let rejected = 0
  for (const row of outcomes) {
    if (row.decision === 'accept') {
      accepted++
      continue
    }
    rejected++
    for (const code of GATE_RULES) {
      if (row.reasonCodes.includes(code)) breakdown[code]++
    }
  }
  const total = accepted + rejected
  const acceptanceRate = total === 0 ? 0 : accepted / total
  return Object.freeze({
    acceptanceRate,
    rejectionBreakdown: Object.freeze({ ...breakdown }),
    accepted,
    rejected,
  })
}

export interface CheckpointTaskOutcome {
  readonly taskId: string
  readonly passedUnderHt: boolean
  readonly passedUnderHtPlus1: boolean
}

/** Late regressions: passed under $h_t$ but failed under $h_{t+1}$ at a sealed checkpoint. */
export function countLateRegressions(checkpoints: readonly CheckpointTaskOutcome[]): number {
  return checkpoints.filter(row => row.passedUnderHt && !row.passedUnderHtPlus1).length
}

/** Per-task pass indicators for a driver at final harness state $h_T^{(d)}$. */
export interface DriverTaskProfile {
  readonly driverId: string
  readonly taskPass: Readonly<Record<string, boolean>>
}

/**
 * Cross-driver transfer matrix $\mathrm{transfer}(h_T^{(d)}, d')$:
 * mean pass rate on target driver $d'$'s held-out tasks using the profile produced under source driver $d$.
 */
export function crossDriverTransferMatrix(
  source: DriverTaskProfile,
  targets: readonly DriverTaskProfile[],
  taskIds: readonly string[],
): Readonly<Record<string, Readonly<Record<string, number>>>> {
  const row: Record<string, number> = {}
  const matrix: Record<string, Record<string, number>> = { [source.driverId]: row }
  for (const target of targets) {
    const shared = taskIds.filter(id => id in source.taskPass && id in target.taskPass)
    const hits = shared.filter(id => source.taskPass[id] && target.taskPass[id]).length
    const rate = shared.length === 0 ? 0 : hits / shared.length
    row[target.driverId] = rate
  }
  return Object.freeze(
    Object.fromEntries(
      Object.entries(matrix).map(([from, row]) => [from, Object.freeze({ ...row })]),
    ),
  )
}

export { PARTITIONS }
