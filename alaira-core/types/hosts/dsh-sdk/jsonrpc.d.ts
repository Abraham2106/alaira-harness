/** One server-to-client notification. */
export interface RpcNotification {
    readonly method: string;
    readonly params: unknown;
}
/** The runtime answered a request with a JSON-RPC error object. */
export declare class RpcResponseError extends Error {
    readonly code: number;
    constructor(method: string, code: number, message: string);
}
/** The runtime exited, or its stdio closed, before a pending request settled. */
export declare class RpcTransportError extends Error {
    constructor(message: string);
}
export interface RpcProcessOptions {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd?: string;
    readonly env: NodeJS.ProcessEnv;
    /** Largest accepted line, so a runaway runtime cannot exhaust host memory. */
    readonly maxLineBytes?: number;
    /** Monotonic time source; wall time must not determine a request deadline. */
    readonly monotonicNow?: () => number;
    /** Answers runtime-to-host requests; without it every such request is refused. */
    readonly onRequest?: (method: string, params: unknown) => Promise<unknown>;
}
/** Owns one runtime subprocess: requests, an ordered notification queue and a bounded shutdown. */
export declare class RpcProcess {
    private readonly child;
    private readonly pending;
    private readonly queue;
    private queueHead;
    private readonly waiters;
    private readonly onRequest;
    private nextId;
    private buffer;
    private queuedBytes;
    private stderrTail;
    private failure;
    private readonly exited;
    private closing;
    private readonly monotonicNow;
    constructor(options: RpcProcessOptions);
    private receive;
    private answer;
    private push;
    private fail;
    private write;
    /** Send one request and wait for its response, cancellation, transport failure or timeout. */
    request(method: string, params: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown>;
    /** Next notification in wire order; rejects when the runtime is gone or the signal aborts. */
    next(signal: AbortSignal): Promise<RpcNotification>;
    /** Ask for shutdown and always reap the process. Trusted evaluations can also require an orderly exit. */
    close(graceMs?: number, requireClean?: boolean): Promise<void>;
    private shutdown;
}
