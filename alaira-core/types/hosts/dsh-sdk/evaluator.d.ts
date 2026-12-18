import type { GitSnapshotter } from '../../tasks/git-snapshot.ts';
import type { EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, ModelMeteringEvidence, ModelTokenCost, TaskEvaluationResultPort, TaskEvaluatorPort, TurnClosureEvidence } from '../../tasks/ports.ts';
import type { CandidateArtifact, TaskDefinition } from '../../tasks/types.ts';
import { type DshIsolatedAuditDeployment } from './isolated-audit.ts';
import { type DshLaunch, type DshTimeouts } from './runtime.ts';
/** Version of this evaluator's observable behaviour; bump it when prompts, capture or accounting change. */
export declare const DSH_SDK_EVALUATOR_VERSION = "dsh-sdk-evaluator-v12";
export interface DshSdkEvaluatorOptions {
    /** Runtime launch without a home; each evaluation gets its own empty home. */
    readonly launch: Omit<DshLaunch, 'dshHome'>;
    /** Absolute directory under which per-evaluation workspaces and homes are created and removed. */
    readonly workRoot: string;
    /** Wall-clock bound for one task turn. */
    readonly turnTimeoutMs?: number;
    readonly timeouts?: DshTimeouts;
    /** Required for `git-snapshot` tasks; without it they are reported unsupported. */
    readonly git?: GitSnapshotter;
    /** Host-only: the caller has pinned a restricted SDK deployment. Never set by the candidate. */
    readonly readPolicyAudit?: true;
    /** Host-only audit composition, one private policy database per independent job. */
    readonly isolatedAudit?: DshIsolatedAuditDeployment;
    /**
     * Evaluation overlay that disables every delegation path (H2.4), applied last so no candidate patch can re-enable
     * it. Only with it can the root session's usage be the complete cost; without it cost stays marked incomplete.
     * It must be a self-contained host overlay. Its exact bytes are captured once and enter the fingerprint. See `hosts-patches/evaluation-no-delegation.cordis.patch.yml`.
     */
    readonly noDelegationPatch?: string;
    /**
     * Host-only resume across quota windows: absolute path of a replay journal (see replay-journal.ts). A result whose
     * identity (task, exact profile bytes, fingerprint, model, limits) matches a recorded complete result is returned
     * without inference. It does not enter the fingerprint: a replayed result is this evaluator's own earlier output.
     */
    readonly replayJournal?: string;
    /**
     * Optional per-task bound on cumulative metered input tokens. Once a model call takes the task past it, the next call
     * is not made and the task is a model `fail` with detail {@link TASK_TOKEN_BUDGET_STOP}; its cost covers the observed
     * calls only. It enters the fingerprint only when set. With an isolated audit the host enforces it (the bridge gets
     * it as `inputTokenBudget`; workspace policy v3 implements it) and the stopped task keeps its policy audit. Without
     * one the runtime is closed before the next call and no audit is read.
     */
    readonly taskTokenBudget?: number;
}
/** Per-evaluation options: the candidate harness as patch files applied above the launch's own patches. */
export interface DshSdkEvaluateOptions {
    readonly patches?: readonly string[];
    /** Immutable prompt-only patch projected from verified profile bytes; mutually exclusive with paths. */
    readonly canonicalProfilePatch?: string;
    /** Host-only copy of the output, captured once before verification. */
    readonly onArtifact?: (artifact: CandidateArtifact) => void;
}
/** An evaluation failure that keeps the tokens already consumed. */
export declare class DshSdkEvaluationError extends Error {
    readonly cost: ModelTokenCost;
    readonly metering?: ModelMeteringEvidence;
    readonly closure?: TurnClosureEvidence;
    constructor(cause: unknown, cost: ModelTokenCost, metering?: ModelMeteringEvidence, closure?: TurnClosureEvidence);
}
export declare class DshSdkTaskEvaluator implements TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, DshSdkEvaluateOptions> {
    #private;
    readonly concurrentSessionIsolation?: true;
    /** The configured per-task input-token budget, so a composition can check it was applied. */
    readonly taskTokenBudget?: number;
    private readonly options;
    constructor(options: DshSdkEvaluatorOptions);
    /** Digest of launch parameters and pinned host overlay; not a transitive binary attestation.
     * The runtime environment can contain secrets and is intentionally excluded from receipts.
     */
    fingerprint(): string;
    evaluate(definition: TaskDefinition, _driver: ModelDriverPort, request: EvaluationRequestPort, authority: EvaluationAuthorityPort, options?: DshSdkEvaluateOptions): Promise<TaskEvaluationResultPort>;
}
/** SHA-256 of a patch file's bytes, for binding a candidate profile to its evaluation record. */
export declare function patchDigest(path: string): Promise<string>;
