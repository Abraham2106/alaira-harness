import { type ExperimentalConditionConfig } from './conditions.ts';
/** The amendment freezes choices absent from the historical manifest; its hash covers every field. */
export interface ExecutionAmendment {
    readonly version: 1;
    readonly preregistrationSha256: string;
    readonly campaign: 'pilot' | 'confirmatory';
    readonly proposerTemperature: number;
    readonly evaluationSeeds: readonly string[];
    readonly models: {
        readonly local: ModelPin;
        readonly api: ModelPin;
        readonly externalProposer: ModelPin;
    };
}
export interface ModelPin {
    readonly family: 'local' | 'api';
    readonly driverId: string;
    readonly modelId: string;
    readonly fingerprint: string;
}
export interface ExecutionRun {
    readonly id: string;
    readonly condition: ExperimentalConditionConfig;
    readonly model: ModelPin;
    readonly externalProposer?: ModelPin;
    readonly proposerSeed?: string;
    readonly proposerTemperature?: number;
    readonly operatorSession?: string;
    readonly profileNamespace: string;
    readonly repetitions: number;
    readonly evaluationSeeds: readonly string[];
    readonly partitions: Readonly<Record<'heldIn' | 'heldOut' | 'sealed', readonly string[]>>;
    readonly host: {
        readonly enabled: boolean;
        readonly maxRounds: number;
        readonly tauPar: number;
        readonly candidateCount: number;
        readonly rho: number;
        readonly costBudget: number;
        readonly partitionSeed: string;
        readonly repetitions: number;
        readonly gateAblation: ExperimentalConditionConfig['gateAblation'];
        readonly proposerSeed?: string;
        readonly proposerTemperature?: number;
    };
}
export interface ExecutionPlan {
    readonly version: 1;
    readonly preregistrationSha256: string;
    readonly amendmentSha256: string;
    readonly manifestDigest: string;
    readonly runs: readonly ExecutionRun[];
}
/** Build a deterministic plan only after model pins and sampling choices have been frozen in an amendment.
 * This does not launch models or prove that a planned operation was executed. */
export declare function buildExecutionPlan(preregistrationBytes: Uint8Array, amendmentBytes: Uint8Array): ExecutionPlan;
