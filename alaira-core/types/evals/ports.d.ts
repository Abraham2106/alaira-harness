import type { CandidateArtifact } from '../tasks/types.ts';
import type { ModelTokenCost, EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluatorPort, TaskEvaluationResultPort } from '../tasks/ports.ts';
import type { ExecutionKey, ExecutionRecord, JudgeVerdict } from './types.ts';
export interface ProductEvaluateOptions {
    readonly patches?: readonly string[];
    /** Host-only copy of the output, delivered once before verification. */
    readonly onArtifact?: (artifact: CandidateArtifact) => void;
}
export interface ProductEvaluator extends TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, ProductEvaluateOptions> {
    evaluate(...args: Parameters<TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, ProductEvaluateOptions>['evaluate']>): Promise<TaskEvaluationResultPort & {
        readonly billedUsd?: number;
    }>;
}
export type ProductAuthority = EvaluationAuthorityPort;
export interface JudgeRequest {
    readonly input: string;
    readonly answer: string;
    readonly rubric: string;
    readonly field?: string;
}
type JudgeBilling = {
    /** Known USD charged for these calls; may be partial when billingComplete is false. */
    readonly billedUsd?: number;
    readonly billingComplete?: boolean;
};
export type JudgeReply = JudgeBilling & ({
    readonly status: 'ok';
    readonly verdict: JudgeVerdict;
    readonly cost: ModelTokenCost;
} | {
    readonly status: 'failed';
    readonly reason: 'truncated' | 'invalid-output' | 'transport';
    readonly cost: ModelTokenCost;
});
export interface JudgePort {
    /** Digest of provider, model, prompt version and generation settings. */
    fingerprint(): string;
    /** "provider/model", compared with the variant to prevent self-judging. */
    readonly identity: string;
    judge(request: JudgeRequest, signal: AbortSignal): Promise<JudgeReply>;
}
export interface EvalRunStore {
    /** Binds the run id to one context digest; a different digest throws. */
    openRun(runId: string, contextDigest: string): void;
    /** Reserves before model work. Marks an older unsettled attempt abandoned and returns how many there are. */
    reserve(key: ExecutionKey): {
        readonly abandonedAttempts: number;
    };
    /** Settles the open reservation exactly once. */
    settle(record: ExecutionRecord): void;
    /** Complete a pending verdict or retry its infrastructure failure, preserving evaluator evidence. */
    resolveJudgement(record: ExecutionRecord): void;
    /** Reopens an evaluator infra_error; judge failures must use resolveJudgement to preserve their evidence. */
    reopen(key: ExecutionKey): void;
    get(key: ExecutionKey): ExecutionRecord | null;
    list(runId: string): readonly ExecutionRecord[];
    /** Records a query of the test split; returns the number so far for this suite. */
    countTestQuery(suiteHash: string, runId: string): number;
    close(): void;
}
/** Host-only text output, kept outside reports and events. */
export interface ArtifactStore {
    put(hash: string, artifact: CandidateArtifact): void;
    get(hash: string): CandidateArtifact | null;
}
export interface LiveSample {
    readonly sampleId: string;
    readonly at: string;
    readonly input: string;
    readonly output: string;
    readonly variantKey: string;
    readonly profileDigest: string;
    readonly consent: true;
}
export interface LiveSampleSource {
    list(fromInclusive: string, toExclusive: string): Promise<readonly LiveSample[]>;
}
export {};
