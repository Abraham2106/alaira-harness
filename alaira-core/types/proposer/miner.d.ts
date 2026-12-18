import type { HeldInFailureTrace, ProposerCampaignView } from '../tasks/index.ts';
import { type PartitionMetricAggregate } from '../tasks/index.ts';
export type EditableSurface = 'prompt' | 'skill' | 'tool' | 'guard' | 'verifier' | 'profile' | 'harness';
export interface FailurePhi {
    readonly c: string;
    readonly q: string;
    readonly m: string;
}
export interface DinFailureRecord {
    readonly taskId: string;
    readonly terminalCause: string;
    readonly causalState: string;
    readonly mechanism: string;
    readonly traceFragments: readonly string[];
}
/** Check-id/detail keyword label. Not a reconstruction of the agent trajectory. */
export declare const FAILURE_DIAGNOSIS_BASIS: 'first-failing-check-id-and-detail';
export type FailureDiagnosisClass = 'instruction' | 'tool-misuse' | 'environment' | 'unclassified';
export interface FailureDiagnosis {
    readonly class: FailureDiagnosisClass;
    readonly basis: typeof FAILURE_DIAGNOSIS_BASIS;
    /** Token or field that fired the rule; empty when unclassified. */
    readonly matched: string;
}
export interface FailureSignatureGroup {
    readonly phi: FailurePhi;
    readonly signatureKey: string;
    readonly surface: EditableSurface;
    readonly diagnosis: FailureDiagnosis;
    /** Present (false) on environment failures: a runtime or sandbox fault that no profile change can fix. */
    readonly editable?: false;
    readonly taskIds: readonly string[];
    readonly occurrences: number;
    readonly boundedFragments: readonly string[];
}
export interface EvidencePackage {
    readonly heldInTaskInstructions?: readonly {
        readonly taskId: string;
        readonly taskVersion: string;
        readonly instruction: string;
    }[];
    readonly manifestDigest?: string;
    readonly heldInMetrics?: PartitionMetricAggregate;
    readonly groups: readonly FailureSignatureGroup[];
}
export declare class FailureMinerError extends Error {
    readonly code: 'VISIBILITY_DENIED' | 'INVALID_INPUT' | 'BOUND_EXCEEDED';
    constructor(code: FailureMinerError['code'], message: string);
}
export declare function signatureKey(phi: FailurePhi): string;
/**
 * Label a held-in verifier trace from the first failing check id and detail.
 * This is not causal reconstruction of the agent trajectory.
 */
export declare function classifyHeldInFailureTrace(trace: HeldInFailureTrace): FailureDiagnosis;
export declare function classifyDinFailure(record: DinFailureRecord): FailureDiagnosis;
/** Reference traces: same generic verifier:output type, different check details. */
export declare const REFERENCE_HELD_IN_FAILURES: Readonly<Record<'instruction' | 'toolMisuse' | 'environment', HeldInFailureTrace>>;
/** Final message without tool calls that was not JSON: DSH ended the turn on the agent's narration. */
export declare const CLOSED_WITH_PROGRESS_TEXT_STATE: 'closed-with-progress-text: the turn ended on a prose message instead of the requested JSON';
export declare function normalizeDinFailures(input: ProposerCampaignView | readonly DinFailureRecord[]): {
    readonly failures: readonly DinFailureRecord[];
    readonly heldInMetrics?: PartitionMetricAggregate;
};
export interface MineFailuresOptions {
    readonly forbiddenTaskIds?: readonly string[];
    readonly manifestDigest?: string;
}
/** Group Din failures by φ=(c,q,m) and emit bounded evidence Bt. */
export declare function mineFailures(input: ProposerCampaignView | readonly DinFailureRecord[], options?: MineFailuresOptions): EvidencePackage;
