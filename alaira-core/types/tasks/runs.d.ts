import type { IsolatedResult, EvaluationRun } from './types.ts';
import type { DockerEvaluationRunner } from './isolation.ts';
/** Transactional queue for isolated CPU work. Quarantine prevents admission of another run. */
export declare class EvaluationRuns {
    private readonly db;
    private readonly maximum;
    constructor(path: string, maximum?: number);
    /** Persist intent without retaining script text, credentials or stdout.
     * @param task Exact versioned task reference supplied by the host.
     * @param script Candidate data; only its checksum is persisted.
     * @param priority User work can pass pending background work, with a bounded five-second aging window.
     * @returns Queued record; no resource has been acquired.
     */
    enqueue(task: string, script: string, priority?: 'user' | 'background'): EvaluationRun;
    /** Claim exactly one pending CPU-container run through an immediate transaction.
     * @param expectedId If provided, claim only when this run is next; never acquire someone else's work.
     * @returns A new epoch, or undefined while busy, empty or a different run is next.
     */
    claim(expectedId?: string): EvaluationRun | undefined;
    /** Execute only the exact claimed script; save the container identity before native creation.
     * @param lease Current claim; stale epochs cannot launch or settle work.
     * @param script Must match the durable intent hash.
     * @param runner Host-configured isolation backend.
     * @param signal Caller cancellation; native cleanup completes before settlement.
     * @returns Observed result; uncertainty remains quarantined without automatic retry.
     */
    execute(lease: EvaluationRun, script: string, runner: Pick<DockerEvaluationRunner, 'run'>, signal?: AbortSignal, timeoutMs?: number): Promise<IsolatedResult>;
    /** Cancel only an unclaimed intent; never releases an active or quarantined range.
     * @param id Host-assigned run identity.
     * @returns Whether this call changed the pending record.
     */
    cancelQueued(id: string): boolean;
    /** Read a detached durable record; opening a second connection never takes over an active owner.
     * @param id Host-assigned run UUID.
     * @returns Record without candidate source or output content.
     */
    get(id: string): EvaluationRun;
    /** Fence an interrupted run without claiming that its process stopped or its resource became free.
     * @param lease Exact observed epoch; compare-and-swap rejects another owner's update.
     */
    quarantine(lease: EvaluationRun): void;
    /** Close only this connection; does not kill processes, erase records or release quarantine. */
    close(): void;
    private hash;
    private reserve;
}
