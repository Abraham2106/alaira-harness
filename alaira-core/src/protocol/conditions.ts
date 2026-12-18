/** Experimental conditions C0–C7 and preregistration manifest (Section VIII, Table V). */
import { createHash } from 'node:crypto'
import { GATE_VERSION } from '../gate/gate.ts'
import { gateRulesFor, type GateRuleId } from '../gate/rules.ts'

/** Campaign partition cardinalities ($n_{\text{in}}, n_{\text{ho}}, n_{\text{sl}}$). */
export interface PartitionSizes {
  readonly nIn: number
  readonly nHo: number
  readonly nSl: number
}

/** Frozen preregistration manifest; must not change after campaign start. */
export interface PreregistrationManifest {
  readonly r: number
  readonly K: number
  readonly T: number
  readonly rho: number
  /** Gamma-4 simpler-or-cheaper margin; hashed only when set, so earlier digests do not change. */
  readonly kappa?: number
  /** Gamma-4 paired-test level; hashed only when set. */
  readonly alpha?: number
  readonly partitionSizes: PartitionSizes
  readonly seed: string
  readonly splitsHash?: string
}

export type ExperimentalConditionId =
  | 'C0'
  | 'C1'
  | 'C2'
  | 'C3'
  | 'C4'
  | 'C5'
  | 'C6'
  | 'C7'

export type ResearchQuestionId = 'RQ1' | 'RQ2' | 'RQ3' | 'RQ4' | 'RQ5'

/** How lineage state is shared when comparing drivers (condition C6). */
export type LineageScope = 'shared-across-drivers' | 'per-model-profile' | 'none'

/**
 * Protocol flags fixed before the campaign (Tabla V). The agent must never edit these at runtime.
 */
export interface ExperimentalConditionConfig {
  readonly id: ExperimentalConditionId
  readonly label: string
  readonly researchQuestions: readonly ResearchQuestionId[]
  readonly selfImprovingEnabled: boolean
  readonly gateAblation: Readonly<{ readonly C1?: boolean; readonly C4?: boolean }>
  readonly dslCheckpointsEnabled: boolean
  readonly externalProposer: boolean
  readonly lineageScope: LineageScope
  readonly manualEngineerReference: boolean
}

const C0_CONFIG = Object.freeze<ExperimentalConditionConfig>({
  id: 'C0',
  label: 'Initial baseline (no self-improvement loop)',
  researchQuestions: Object.freeze(['RQ1']),
  selfImprovingEnabled: false,
  gateAblation: Object.freeze({}),
  dslCheckpointsEnabled: false,
  externalProposer: false,
  lineageScope: 'none',
  manualEngineerReference: false,
})

const C1_CONFIG = Object.freeze<ExperimentalConditionConfig>({
  id: 'C1',
  label: 'C1 adapted to Alaira (promotion R1/R4/R5, no sealed checkpoints)',
  researchQuestions: Object.freeze(['RQ1', 'RQ2']),
  selfImprovingEnabled: true,
  gateAblation: Object.freeze({ C1: true }),
  dslCheckpointsEnabled: false,
  externalProposer: false,
  lineageScope: 'per-model-profile',
  manualEngineerReference: false,
})

const C2_CONFIG = Object.freeze<ExperimentalConditionConfig>({
  id: 'C2',
  label: 'Full ALAIRA-HARNESS ($\\Gamma$ R1–R5 + $D_{sl}$ checkpoints)',
  researchQuestions: Object.freeze(['RQ1', 'RQ2', 'RQ3', 'RQ4', 'RQ5']),
  selfImprovingEnabled: true,
  gateAblation: Object.freeze({}),
  dslCheckpointsEnabled: true,
  externalProposer: false,
  lineageScope: 'per-model-profile',
  manualEngineerReference: false,
})

const C3_CONFIG = Object.freeze<ExperimentalConditionConfig>({
  id: 'C3',
  label: 'ALAIRA-HARNESS without $D_{sl}$',
  researchQuestions: Object.freeze(['RQ3']),
  selfImprovingEnabled: true,
  gateAblation: Object.freeze({}),
  dslCheckpointsEnabled: false,
  externalProposer: false,
  lineageScope: 'per-model-profile',
  manualEngineerReference: false,
})

const C4_CONFIG = Object.freeze<ExperimentalConditionConfig>({
  id: 'C4',
  label: 'ALAIRA without safety/cost criteria (ablation C4)',
  researchQuestions: Object.freeze(['RQ2']),
  selfImprovingEnabled: true,
  gateAblation: Object.freeze({ C4: true }),
  dslCheckpointsEnabled: true,
  externalProposer: false,
  lineageScope: 'per-model-profile',
  manualEngineerReference: false,
})

const C5_CONFIG = Object.freeze<ExperimentalConditionConfig>({
  id: 'C5',
  label: 'External proposer Meta-Harness mode',
  researchQuestions: Object.freeze(['RQ4']),
  selfImprovingEnabled: true,
  gateAblation: Object.freeze({}),
  dslCheckpointsEnabled: true,
  externalProposer: true,
  lineageScope: 'per-model-profile',
  manualEngineerReference: false,
})

const C7_CONFIG = Object.freeze<ExperimentalConditionConfig>({
  id: 'C7',
  label: 'Manual engineer reference',
  researchQuestions: Object.freeze(['RQ1']),
  selfImprovingEnabled: false,
  gateAblation: Object.freeze({}),
  dslCheckpointsEnabled: false,
  externalProposer: false,
  lineageScope: 'none',
  manualEngineerReference: true,
})

/** All Table V condition factories keyed by id. */
export const EXPERIMENTAL_CONDITIONS = Object.freeze({
  C0: C0_CONFIG,
  C1: C1_CONFIG,
  C2: C2_CONFIG,
  C3: C3_CONFIG,
  C4: C4_CONFIG,
  C5: C5_CONFIG,
  C7: C7_CONFIG,
}) satisfies Readonly<Record<Exclude<ExperimentalConditionId, 'C6'>, ExperimentalConditionConfig>>

/** C6 variant: shared lineage across drivers versus an isolated profile per model. */
export function createC6ConditionConfig(
  lineageScope: Extract<LineageScope, 'shared-across-drivers' | 'per-model-profile'>,
): ExperimentalConditionConfig {
  return Object.freeze<ExperimentalConditionConfig>({
    id: 'C6',
    label:
      lineageScope === 'shared-across-drivers'
        ? 'Cross-driver transfer (shared lineage)'
        : 'Cross-driver transfer (per-model profile)',
    researchQuestions: Object.freeze(['RQ5']),
    selfImprovingEnabled: true,
    gateAblation: Object.freeze({}),
    dslCheckpointsEnabled: true,
    externalProposer: false,
    lineageScope,
    manualEngineerReference: false,
  })
}

/** Returns the canonical frozen config for conditions C0–C5 and C7. */
export function conditionConfig(id: Exclude<ExperimentalConditionId, 'C6'>): ExperimentalConditionConfig {
  return EXPERIMENTAL_CONDITIONS[id]
}

/** C6 has two canonical variants; all other conditions have a fixed lineage. */
export type ConditionGateQuery =
  | Readonly<{ conditionId: Exclude<ExperimentalConditionId, 'C6'> }>
  | Readonly<{ conditionId: 'C6'; lineageScope: Exclude<LineageScope, 'none'> }>

export interface ConditionGateReport {
  readonly scope: 'configured-promotion-policy'
  readonly conditionId: ExperimentalConditionId
  readonly lineageScope: LineageScope
  readonly sealedCheckpointsEnabled: boolean
  readonly policy: 'no-loop-gate' | 'full-r1-r5' | 'c1-adapted' | 'c4-no-promotion-r2-r3'
  readonly gateVersion: typeof GATE_VERSION | null
  readonly effectiveRules: readonly GateRuleId[]
}

/**
 * Project the canonical, configured promotion policy. This neither enables an experiment nor attests execution,
 * runtime confinement, audit coverage, or compliance with any rule.
 */
export function describeConditionGate(query: ConditionGateQuery): ConditionGateReport {
  let config: ExperimentalConditionConfig
  if (query.conditionId === 'C6') {
    if (query.lineageScope !== 'shared-across-drivers' && query.lineageScope !== 'per-model-profile') {
      throw new Error('C6 requires a canonical lineage scope')
    }
    config = createC6ConditionConfig(query.lineageScope)
  } else {
    if (!Object.hasOwn(EXPERIMENTAL_CONDITIONS, query.conditionId)) throw new Error('Unknown experimental condition')
    config = conditionConfig(query.conditionId)
  }
  return Object.freeze({
    scope: 'configured-promotion-policy',
    conditionId: config.id,
    lineageScope: config.lineageScope,
    sealedCheckpointsEnabled: config.dslCheckpointsEnabled,
    policy: !config.selfImprovingEnabled ? 'no-loop-gate'
      : config.gateAblation.C1 ? 'c1-adapted'
      : config.gateAblation.C4 ? 'c4-no-promotion-r2-r3'
      : 'full-r1-r5',
    gateVersion: config.selfImprovingEnabled ? GATE_VERSION : null,
    effectiveRules: Object.freeze(config.selfImprovingEnabled ? gateRulesFor(config.gateAblation).map(rule => rule.id) : []),
  })
}

function canonicalManifestPayload(manifest: PreregistrationManifest): string {
  const payload = {
    K: manifest.K,
    T: manifest.T,
    ...(manifest.alpha === undefined ? {} : { alpha: manifest.alpha }),
    ...(manifest.kappa === undefined ? {} : { kappa: manifest.kappa }),
    partitionSizes: {
      nHo: manifest.partitionSizes.nHo,
      nIn: manifest.partitionSizes.nIn,
      nSl: manifest.partitionSizes.nSl,
    },
    r: manifest.r,
    rho: manifest.rho,
    seed: manifest.seed,
    ...(manifest.splitsHash === undefined ? {} : { splitsHash: manifest.splitsHash }),
  }
  return JSON.stringify(payload)
}

/** SHA-256 digest over the preregistered manifest (`r`, `K`, `T`, `rho`, partition sizes, `seed`, and opt-in gate fields). */
export function preregistrationManifestDigest(manifest: PreregistrationManifest): string {
  return createHash('sha256').update(canonicalManifestPayload(manifest), 'utf8').digest('hex')
}

/** Default manifest used by integration tests and campaign runners. */
export function defaultPreregistrationManifest(
  overrides: Partial<PreregistrationManifest> = {},
): PreregistrationManifest {
  return Object.freeze({
    r: overrides.r ?? 2,
    K: overrides.K ?? 2,
    T: overrides.T ?? 8,
    rho: overrides.rho ?? 0.1,
    ...(overrides.kappa === undefined ? {} : { kappa: overrides.kappa }),
    ...(overrides.alpha === undefined ? {} : { alpha: overrides.alpha }),
    partitionSizes: Object.freeze({
      nIn: overrides.partitionSizes?.nIn ?? 120,
      nHo: overrides.partitionSizes?.nHo ?? 60,
      nSl: overrides.partitionSizes?.nSl ?? 40,
    }),
    seed: overrides.seed ?? 'alaira-protocol-seed-v1',
    ...(overrides.splitsHash === undefined ? {} : { splitsHash: overrides.splitsHash }),
  })
}
