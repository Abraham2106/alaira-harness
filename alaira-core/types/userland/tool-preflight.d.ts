import type { ToolEffect } from './loader.ts';
import type { ModelHarnessProfile } from './types.ts';
import { type UserlandIsolatedExecutor } from './isolated-execution.ts';
export type UserlandToolManifest = {
    readonly version: 1;
    readonly name: string;
    readonly effect: ToolEffect;
    /** Relative path from the tool directory to an automated test entry (Node script). */
    readonly test: string;
    /** Relative handler for an admitted effect; dispatch requires the OS-confined userland executor. */
    readonly handler?: string;
    /** Model-visible description; required together with `handler` for a callable tool. */
    readonly description?: string;
    /** JSON Schema object for model arguments. */
    readonly parameters?: Record<string, unknown>;
};
import { CALLABLE_USERLAND_TOOL_EFFECTS, KERNEL_RESERVED_TOOL_NAMES, ToolPreflightRejectedError, isCallableUserlandToolEffect, type CallableUserlandToolEffect, type ToolPreflightResult } from './tool-policy.ts';
export { CALLABLE_USERLAND_TOOL_EFFECTS, KERNEL_RESERVED_TOOL_NAMES, ToolPreflightRejectedError, isCallableUserlandToolEffect, type CallableUserlandToolEffect, type ToolPreflightResult };
/** Parse a userland tool manifest at a digest-bound snapshot path. */
export declare function parseUserlandToolManifest(raw: unknown, manifestPath: string): UserlandToolManifest;
export type PreflightUserlandToolsOptions = {
    /** When set, only these tool directory names are checked (used for candidate deltas). */
    readonly tools?: readonly string[];
    /** Exact candidate snapshot whose digests authorize the code bundle. */
    readonly profile?: ModelHarnessProfile;
    /** Required for executable effects; direct host execution is never used. */
    readonly executor?: UserlandIsolatedExecutor;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
};
/**
 * Run each eligible userland tool self-test in a host-provided OS-confined runner.
 * Missing snapshots or runners fail closed before candidate code is dispatched.
 * Intended to run before campaign evaluation consumes budget.
 */
export declare function preflightUserlandTools(workspaceRoot: string, options?: PreflightUserlandToolsOptions): Promise<readonly ToolPreflightResult[]>;
/** Fail closed when any selected tool test does not pass. */
export declare function assertUserlandToolsPreflight(workspaceRoot: string, options?: PreflightUserlandToolsOptions): Promise<readonly ToolPreflightResult[]>;
