/** Userland tool effect policy and the preflight rejection error. Pure (ADR-D5). */
import type { ToolEffect } from './loader.ts';
/** Effects currently admitted into the model-callable tool list. */
export declare const CALLABLE_USERLAND_TOOL_EFFECTS: readonly ["read-only", "workspace-write"];
export type CallableUserlandToolEffect = (typeof CALLABLE_USERLAND_TOOL_EFFECTS)[number];
export declare const KERNEL_RESERVED_TOOL_NAMES: readonly ["run_isolated", "read_file", "write_file"];
export declare function isCallableUserlandToolEffect(effect: ToolEffect): effect is CallableUserlandToolEffect;
export type ToolPreflightResult = {
    readonly tool: string;
    readonly effect: ToolEffect;
    readonly passed: boolean;
    readonly detail: string;
};
export declare class ToolPreflightRejectedError extends Error {
    readonly results: readonly ToolPreflightResult[];
    readonly code: "tool-preflight-rejected";
    constructor(results: readonly ToolPreflightResult[]);
}
