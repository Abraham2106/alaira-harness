import type { ModelHarnessProfile } from './types.ts';
export type UserlandExecutionKind = 'preflight' | 'tool' | 'guard' | 'verifier';
export type UserlandIsolatedResult = {
    readonly status: 'completed' | 'failed' | 'cancelled' | 'unsupported' | 'quarantined';
    readonly stdout: string;
    readonly exitCode: number | null;
    readonly cleanupConfirmed: boolean;
};
/** Host-owned capability; implementations must enforce OS confinement and await cleanup. */
export type UserlandIsolatedExecutor = (input: {
    readonly kind: UserlandExecutionKind;
    readonly script: string;
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
}) => Promise<UserlandIsolatedResult>;
export type UserlandCodeInvocation = {
    readonly kind: UserlandExecutionKind;
    readonly files: Readonly<Record<string, string>>;
    readonly entry: string;
    readonly mode: 'script' | 'module';
    readonly input?: unknown;
    readonly exportName?: string;
    readonly resultProtocol?: 'guard-strict-v1';
    readonly timeoutMs: number;
    readonly signal?: AbortSignal;
};
export type UserlandCodeResult = {
    readonly ok: true;
    readonly stdout: string;
    readonly value?: unknown;
} | {
    readonly ok: false;
    readonly detail: string;
};
/** Read only code/data files that are members of the exact profile and stay under its root. */
export declare function readProfileSurfaceFiles(workspaceRoot: string, profile: ModelHarnessProfile, directory: string): Promise<Readonly<Record<string, string>>>;
/** Materialize only the supplied profile files in Docker's disposable `/work` tmpfs. */
export declare function buildUserlandExecutionScript(invocation: UserlandCodeInvocation): string;
/** Invoke one candidate surface and require a completed, cleaned-up container. */
export declare function executeUserlandCode(executor: UserlandIsolatedExecutor | undefined, invocation: UserlandCodeInvocation): Promise<UserlandCodeResult>;
