import type { ModelHarnessProfile } from './types.ts';
import { type UserlandIsolatedExecutor } from './isolated-execution.ts';
export type VerifierStance = 'supports' | 'disputes' | 'inconclusive';
export type VerifierOpinion = {
    readonly stance: VerifierStance;
    readonly notes: string;
};
export type UserlandVerifierManifest = {
    readonly version: 1;
    readonly name: string;
    /** Relative module under the verifier directory exporting `review(context)`. */
    readonly handler: string;
};
export type RunUserlandVerifierInput = {
    readonly workspaceRoot: string;
    /** Exact candidate snapshot whose digests authorize the executable bundle. */
    readonly profile: ModelHarnessProfile;
    /** Host-provided OS-confined execution capability. */
    readonly executor: UserlandIsolatedExecutor;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
    /** Directory name under userland/verifiers/<name> */
    readonly verifierName: string;
    /** Strictly bounded diagnostic context; must not include sealed partition material. */
    readonly projectedContext: Record<string, unknown>;
};
/**
 * Run a userland verifier in the host's OS-confined runner and return an auxiliary opinion.
 * The wrapper has no VerificationMark authority and never receives held-out or sealed data.
 */
export declare function runUserlandVerifierSubagent(input: RunUserlandVerifierInput): Promise<VerifierOpinion>;
