import type { ModelMeteringEvidence, TurnClosureEvidence } from '../../tasks/ports.ts';
import { RpcProcess } from './jsonrpc.ts';
/** How to start a runtime. Every path is absolute so a run never depends on the caller's directory. */
export interface DshLaunch {
    /** Node executable that runs the dsh entry. */
    readonly nodePath: string;
    /** Extra Node arguments before the entry, for example a TypeScript loader for a source checkout. */
    readonly nodeArgs?: readonly string[];
    /** The dsh entry file (`bin.js` of an installed or built DeepSeek Harness). */
    readonly dshBin: string;
    /** Profile to boot; `sdk` serves the JSON-RPC protocol. */
    readonly profile?: string;
    /** Ordered Cordis patch files applied over the profile, lowest priority first. */
    readonly patches?: readonly string[];
    /** Isolated Harness home; never the user's own. */
    readonly dshHome: string;
    /** Complete child environment apart from DSH_HOME; defaults to the caller's. */
    readonly env?: NodeJS.ProcessEnv;
}
export interface DshRoute {
    readonly provider: string;
    readonly model: string;
    readonly maxTokens?: number;
}
export interface DshTurn {
    readonly sessionId: string;
    /** Concatenated text of the last assistant message; empty when the model produced none. */
    readonly finalResponse: string;
    /** `turn/end` reason kind, or null when the turn never reported an end. */
    readonly finishReason: string | null;
    readonly closure: TurnClosureEvidence;
    readonly metering: ModelMeteringEvidence;
    readonly modelCalls: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    /** At least one call was observed; every call was metered and no interruption or retry was reported. */
    readonly usageComplete: boolean;
    /**
     * Set when the input-token budget stopped the turn before its next model call. A runtime-enforced stop closes the
     * runtime; a host-enforced one ends the turn in the host, so the session stays auditable.
     */
    readonly budgetStop?: typeof TASK_TOKEN_BUDGET_STOP;
}
/** Distinct stop reason of a turn ended by its per-task input-token budget. */
export declare const TASK_TOKEN_BUDGET_STOP = "task-token-budget";
export interface DshTurnLimits {
    /** Cumulative metered input tokens after which the turn is stopped before its next model call. */
    readonly inputTokenBudget?: number;
    /**
     * The audited host enforces the budget itself: it cancels the turn before dispatching the next request, with hook
     * reason {@link TASK_TOKEN_BUDGET_STOP}. The runtime then only observes; a call that starts after the budget was
     * passed means the host did not enforce it, and the turn fails.
     */
    readonly enforcedByHost?: boolean;
}
export declare class DshTurnError extends Error {
    readonly closure: TurnClosureEvidence;
    constructor(reason: string | null, closure: TurnClosureEvidence);
}
/** Content-free audit readback; only a caller that pins the deployment may use it as evidence. */
export interface DshPolicyAudit {
    readonly state: 'complete' | 'incomplete';
    readonly violations: number;
}
export interface DshTimeouts {
    readonly initializeMs?: number;
    readonly requestMs?: number;
}
/** A started runtime bound to one workspace directory and one model route. */
export declare class DshSdkRuntime {
    private readonly rpc;
    readonly serverVersion: string;
    private readonly requestMs;
    private lastCompletedSession;
    private constructor();
    /**
     * Start the runtime and complete the `initialize` handshake.
     * @param launch Absolute launch description.
     * @param cwd Workspace directory recorded on every session this runtime creates.
     * @param route Provider and model every session runs on; the runtime validates it.
     */
    static start(launch: DshLaunch, cwd: string, route: DshRoute, timeouts?: DshTimeouts, signal?: AbortSignal): Promise<DshSdkRuntime>;
    /** Initialize a caller-owned stdio process and take ownership of it. */
    static connect(rpc: RpcProcess, cwd: string, route: DshRoute, timeouts?: DshTimeouts, signal?: AbortSignal): Promise<DshSdkRuntime>;
    /**
     * Run one user turn on a fresh session and wait until the whole agent is idle again.
     * @param text Prompt sent verbatim as the user message.
     * @param signal Aborting stops waiting; the caller then closes the runtime.
     * @param onUsage Lower bound of tokens and model calls observed so far; may precede a turn failure.
     * @param limits A runtime-enforced budget stop closes this runtime at once, before the agent can start another model
     *   call, and returns the partial turn with `budgetStop`; that session never becomes auditable. A host-enforced stop
     *   returns the same partial turn after the host ended it, and the session can be audited.
     */
    prompt(text: string, signal: AbortSignal, onUsage?: (total: number, modelCalls: number, metering: ModelMeteringEvidence) => void, limits?: DshTurnLimits): Promise<DshTurn>;
    /**
     * Read only a content-free snapshot for the just-completed turn from an explicitly trusted deployment.
     * Unsupported or malformed responses never produce an audited zero.
     */
    readEvaluationAudit(sessionId: string, signal: AbortSignal): Promise<DshPolicyAudit>;
    /** Always reap the process; an audited success also requires its explicit orderly shutdown receipt. */
    close(requireClean?: boolean): Promise<void>;
}
