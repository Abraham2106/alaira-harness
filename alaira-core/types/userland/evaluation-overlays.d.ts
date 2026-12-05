import type { ModelHarnessProfile } from './types.ts';
import { type ToolPolicyClasses } from './loader.ts';
import { type IsolatedCallableUserlandTool } from './tool-invoke.ts';
import { type UserlandIsolatedExecutor } from './isolated-execution.ts';
import { type VerifierOpinion } from './verifier-subagent.ts';
/** Userland prefixes the isolated evaluator may consume. */
export declare const EVALUATION_SURFACE_PREFIXES: Readonly<{
    readonly prompt: "userland/prompts/";
    readonly skill: "userland/skills/";
    readonly tool: "userland/tools/";
    readonly guard: "userland/guards/";
    readonly verifier: "userland/verifiers/";
}>;
export type EvaluationOverlaySurface = keyof typeof EVALUATION_SURFACE_PREFIXES;
/** Guard or verifier denied an isolated evaluation without touching partition payloads. */
export declare class UserlandVerifierDisputedError extends Error {
    readonly code: "userland-verifier-disputed";
    constructor(message: string);
}
export type IsolatedEvaluationOverlay = {
    /** Prompt and skill text joined for the evaluation system message. */
    readonly systemText: string;
    /** Surfaces present on this snapshot. */
    readonly surfaces: readonly EvaluationOverlaySurface[];
    /** Digests of loaded skill manifests. */
    readonly skillDigests: readonly string[];
    /** Tool directory names that passed preflight. */
    readonly toolNames: readonly string[];
    /** Preflighted snapshot tools the model may call (read-only or session-bound workspace-write). */
    readonly callableTools: readonly IsolatedCallableUserlandTool[];
    /** Guard directory names bound to this snapshot. */
    readonly guardNames: readonly string[];
    /** Verifier directory names bound to this snapshot. */
    readonly verifierNames: readonly string[];
    /** Drop overlay registrations. */
    readonly dispose: () => void;
    /** Run declared pre-step guards on overlay identity only. */
    assertPreStep(): Promise<void>;
    /**
     * Ask declared verifiers for an auxiliary opinion.
     * @param profileDigest Evaluated snapshot digest; never a partition payload.
     */
    consultVerifiers(profileDigest: string): Promise<readonly VerifierOpinion[]>;
};
export type OpenIsolatedEvaluationOverlaysInput = {
    readonly workspaceRoot: string;
    readonly profile: ModelHarnessProfile;
    readonly policyClasses: ToolPolicyClasses;
    readonly toolPreflightTimeoutMs?: number;
    /** Host-owned OS-confined execution capability for every candidate code surface. */
    readonly executor?: UserlandIsolatedExecutor;
    /** Require explicit framed guard decisions on Linux; omitted preserves existing guard semantics. */
    readonly strictLinuxGuards?: boolean;
    readonly signal?: AbortSignal;
};
/**
 * Classify a userland artifact path for isolated evaluation.
 * @param path Relative posix artifact path.
 * @returns Surface name, or null when the executor must fail closed.
 */
export declare function evaluationSurfaceOf(path: string): EvaluationOverlaySurface | null;
/**
 * Load digest-bound overlays for one isolated snapshot.
 * Skills join the system text. All executable surfaces run through the host's OS-confined runner.
 * process/network/admin tools stay off the model list. Verifiers have no mark authority.
 * @param input Snapshot root, profile and host tool policy.
 */
export declare function openIsolatedEvaluationOverlays(input: OpenIsolatedEvaluationOverlaysInput): Promise<IsolatedEvaluationOverlay>;
