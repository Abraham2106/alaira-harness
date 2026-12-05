import type { EvaluationAuthorityPort } from './ports.ts';
/** A timer requests cancellation; monotonic boundary checks decide whether work may still be committed. */
export declare function evaluationFence(authority: Pick<EvaluationAuthorityPort, 'signal' | 'alive'>, timeoutMs: number, now?: () => number): {
    signal: AbortSignal;
    assertLive: () => void;
};
