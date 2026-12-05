/** Only hooks userland guards may register; kernel ToolPolicy remains authoritative. */
export declare const USERLAND_GUARD_HOOKS: readonly ["agent/pre-step", "tools/post-execute", "agent/turn-stopping"];
export type UserlandGuardHook = (typeof USERLAND_GUARD_HOOKS)[number];
export declare const USERLAND_GUARD_TIMEOUT_MS = 8000;
export type UserlandGuardManifest = {
    readonly version: 1;
    readonly name: string;
    readonly hook: UserlandGuardHook;
    /** Relative module path under the guard directory exporting `runGuard(payload)`. */
    readonly handler: string;
};
export type KernelToolDecision = {
    readonly kind: 'allow';
} | {
    readonly kind: 'deny';
    readonly reason: string;
} | {
    readonly kind: 'ask';
    readonly reason?: string;
};
export type UserlandToolMutation = {
    readonly kind: 'allow';
} | {
    readonly kind: 'deny';
    readonly reason: string;
};
export declare class UserlandGuardRejectedError extends Error {
    readonly code: "userland-guard-rejected";
    constructor(message: string);
}
/**
 * Require an explicit decision at the isolated evaluation process boundary.
 * @param raw JSON decoded from exactly one complete result record.
 * @returns A validated allow or deny decision, never abstention.
 */
export declare function parseEvaluationGuardDecision(raw: unknown): UserlandToolMutation;
/**
 * Validate a serialized version-one guard declaration.
 * @param raw Untrusted manifest JSON.
 * @param manifestPath Relative manifest path for diagnostics.
 * @returns The validated guard manifest.
 */
export declare function parseGuardManifest(raw: unknown, manifestPath: string): UserlandGuardManifest;
/**
 * Kernel ToolPolicy is final: userland cannot upgrade a kernel denial or ask into allow.
 */
export declare function mergeKernelAndUserlandToolDecision(kernel: KernelToolDecision, userland?: UserlandToolMutation): KernelToolDecision;
/** Invoke a userland guard handler with a deadline and wait for aborted sandbox cleanup. */
export declare function invokeUserlandGuard<T>(handler: (signal: AbortSignal) => Promise<T>, timeoutMs?: number, parentSignal?: AbortSignal): Promise<T>;
export type LoadedUserlandGuard = UserlandGuardManifest & {
    readonly directory: string;
};
export declare function loadUserlandGuards(workspaceRoot: string): Promise<readonly LoadedUserlandGuard[]>;
export type UserlandGuardCordisHost = {
    on(event: 'agent/pre-step' | 'agent/turn-stopping', listener: (payload: unknown, next: () => Promise<unknown>) => Promise<unknown>): void;
    on(event: 'tools/post-execute', listener: (payload: unknown, result: unknown, next: () => Promise<unknown>) => Promise<unknown>): void;
};
/**
 * Register parsed userland guards on a Cordis-like host. Hooks run with a fixed timeout.
 * Post-execute handlers may only tighten decisions; they never override kernel denials.
 */
export declare function mountUserlandGuards(host: UserlandGuardCordisHost, workspaceRoot: string, handlers: Readonly<Record<string, (payload: unknown) => Promise<UserlandToolMutation | void>>>): void;
