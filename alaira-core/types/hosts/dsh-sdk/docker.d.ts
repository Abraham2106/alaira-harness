import type { IsolationConfig } from '../../tasks/types.ts';
import { type DshPolicyAudit, type DshRoute, type DshTimeouts, type DshTurn } from './runtime.ts';
/** A runtime and its container have the same owner; close confirms container removal. */
export declare class DockerDshSdkRuntime {
    private readonly session;
    private readonly runtime;
    private closing;
    private constructor();
    /**
     * Start an SDK entry baked into a pinned image. No host files, credentials, GPU or network are mounted.
     * The image must provide Node at `/usr/local/bin/node` and an SDK entry under `/opt/alaira/`.
     */
    static start(config: IsolationConfig, dshBin: string, route: DshRoute, fixtures?: Readonly<Record<string, string>>, options?: {
        signal?: AbortSignal;
        timeouts?: DshTimeouts;
        imagePatches?: readonly string[];
        reserve?: (name: string) => void | Promise<void>;
    }): Promise<DockerDshSdkRuntime>;
    /** Run one SDK turn. Cancellation must be followed by `close()` to remove the container. */
    prompt(text: string, signal: AbortSignal): Promise<DshTurn>;
    /** Read the exact completed session's audit from the pinned SDK before container removal. */
    readEvaluationAudit(sessionId: string, signal: AbortSignal): Promise<DshPolicyAudit>;
    /** Read one file from the confined workspace before closing it. */
    readFile(path: string, signal?: AbortSignal): Promise<string | undefined>;
    /** Stop the stdio client and remove the exact container; failure remains visible and retryable. */
    close(): Promise<void>;
    private closeOnce;
}
