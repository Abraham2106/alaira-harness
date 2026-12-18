import { GATE_VERSION } from '../gate/gate.ts';
import { type GateRuleId } from '../gate/rules.ts';
/** Campaign partition cardinalities ($n_{\text{in}}, n_{\text{ho}}, n_{\text{sl}}$). */
export interface PartitionSizes {
    readonly nIn: number;
    readonly nHo: number;
    readonly nSl: number;
}
/** Frozen preregistration manifest; must not change after campaign start. */
export interface PreregistrationManifest {
    readonly r: number;
    readonly K: number;
    readonly T: number;
    readonly rho: number;
    /** Gamma-4 simpler-or-cheaper margin; hashed only when set, so earlier digests do not change. */
    readonly kappa?: number;
    /** Gamma-4 paired-test level; hashed only when set. */
    readonly alpha?: number;
    readonly partitionSizes: PartitionSizes;
    readonly seed: string;
    readonly splitsHash?: string;
}
export type ExperimentalConditionId = 'C0' | 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7';
export type ResearchQuestionId = 'RQ1' | 'RQ2' | 'RQ3' | 'RQ4' | 'RQ5';
/** How lineage state is shared when comparing drivers (condition C6). */
export type LineageScope = 'shared-across-drivers' | 'per-model-profile' | 'none';
/**
 * Protocol flags fixed before the campaign (Tabla V). The agent must never edit these at runtime.
 */
export interface ExperimentalConditionConfig {
    readonly id: ExperimentalConditionId;
    readonly label: string;
    readonly researchQuestions: readonly ResearchQuestionId[];
    readonly selfImprovingEnabled: boolean;
    readonly gateAblation: Readonly<{
        readonly C1?: boolean;
        readonly C4?: boolean;
    }>;
    readonly dslCheckpointsEnabled: boolean;
    readonly externalProposer: boolean;
    readonly lineageScope: LineageScope;
    readonly manualEngineerReference: boolean;
}
/** All Table V condition factories keyed by id. */
export declare const EXPERIMENTAL_CONDITIONS: Readonly<{
    C0: Readonly<ExperimentalConditionConfig>;
    C1: Readonly<ExperimentalConditionConfig>;
    C2: Readonly<ExperimentalConditionConfig>;
    C3: Readonly<ExperimentalConditionConfig>;
    C4: Readonly<ExperimentalConditionConfig>;
    C5: Readonly<ExperimentalConditionConfig>;
    C7: Readonly<ExperimentalConditionConfig>;
}>;
/** C6 variant: shared lineage across drivers versus an isolated profile per model. */
export declare function createC6ConditionConfig(lineageScope: Extract<LineageScope, 'shared-across-drivers' | 'per-model-profile'>): ExperimentalConditionConfig;
/** Returns the canonical frozen config for conditions C0–C5 and C7. */
export declare function conditionConfig(id: Exclude<ExperimentalConditionId, 'C6'>): ExperimentalConditionConfig;
/** C6 has two canonical variants; all other conditions have a fixed lineage. */
export type ConditionGateQuery = Readonly<{
    conditionId: Exclude<ExperimentalConditionId, 'C6'>;
}> | Readonly<{
    conditionId: 'C6';
    lineageScope: Exclude<LineageScope, 'none'>;
}>;
export interface ConditionGateReport {
    readonly scope: 'configured-promotion-policy';
    readonly conditionId: ExperimentalConditionId;
    readonly lineageScope: LineageScope;
    readonly sealedCheckpointsEnabled: boolean;
    readonly policy: 'no-loop-gate' | 'full-r1-r5' | 'c1-adapted' | 'c4-no-promotion-r2-r3';
    readonly gateVersion: typeof GATE_VERSION | null;
    readonly effectiveRules: readonly GateRuleId[];
}
/**
 * Project the canonical, configured promotion policy. This neither enables an experiment nor attests execution,
 * runtime confinement, audit coverage, or compliance with any rule.
 */
export declare function describeConditionGate(query: ConditionGateQuery): ConditionGateReport;
/** SHA-256 digest over the preregistered manifest (`r`, `K`, `T`, `rho`, partition sizes, `seed`, and opt-in gate fields). */
export declare function preregistrationManifestDigest(manifest: PreregistrationManifest): string;
/** Default manifest used by integration tests and campaign runners. */
export declare function defaultPreregistrationManifest(overrides?: Partial<PreregistrationManifest>): PreregistrationManifest;
