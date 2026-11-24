/** Experimental conditions C0–C7 and preregistration manifest (Section VIII, Table V). */
import { createHash } from 'node:crypto'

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
  label: 'Reproduced Self-Harness (ablation C1, no $D_{sl}$)',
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

function canonicalManifestPayload(manifest: PreregistrationManifest): string {
  const payload = {
    K: manifest.K,
    T: manifest.T,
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

/** SHA-256 digest over the preregistered manifest (`r`, `K`, `T`, `rho`, partition sizes, `seed`). */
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
    partitionSizes: Object.freeze({
      nIn: overrides.partitionSizes?.nIn ?? 120,
      nHo: overrides.partitionSizes?.nHo ?? 60,
      nSl: overrides.partitionSizes?.nSl ?? 40,
    }),
    seed: overrides.seed ?? 'alaira-protocol-seed-v1',
    ...(overrides.splitsHash === undefined ? {} : { splitsHash: overrides.splitsHash }),
  })
}
