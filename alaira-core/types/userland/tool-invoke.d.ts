/** Snapshot-bound userland tool invocation through the host's OS-confined runner. */
import type { ModelHarnessProfile } from './types.ts';
import { type UserlandIsolatedExecutor } from './isolated-execution.ts';
import { type CallableUserlandToolEffect } from './tool-preflight.ts';
export declare const USERLAND_TOOL_INVOKE_TIMEOUT_MS = 8000;
export type IsolatedCallableUserlandTool = {
    readonly name: string;
    readonly digest: string;
    readonly effect: CallableUserlandToolEffect;
    readonly schema: {
        readonly name: string;
        readonly description: string;
        readonly parameters: Record<string, unknown>;
    };
    invoke(args: unknown, signal?: AbortSignal): Promise<{
        readonly isError: boolean;
        readonly value: unknown;
    }>;
};
/**
 * Load model-callable tools from an exact, digest-verified snapshot.
 * Every handler invocation goes through the host's OS-confined runner; no host child fallback exists.
 * `workspace-write` handlers still return a write intent that the evaluator binds to its file session.
 */
export declare function loadCallableUserlandTools(workspaceRoot: string, toolNames: readonly string[], profile: ModelHarnessProfile, executor: UserlandIsolatedExecutor | undefined, timeoutMs?: number): Promise<readonly IsolatedCallableUserlandTool[]>;
