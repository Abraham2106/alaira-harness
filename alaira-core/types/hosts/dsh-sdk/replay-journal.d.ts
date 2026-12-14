import type { TaskEvaluationResultPort } from '../../tasks/ports.ts';
export interface ReplayKeyInput {
    readonly taskId: string;
    readonly taskVersion: string;
    readonly manifestHash: string;
    readonly profile: string;
    readonly evaluatorFingerprint: string;
    readonly provider: string;
    readonly model: string;
    readonly maxTokens: number | null;
}
export declare const replayKey: (k: ReplayKeyInput) => string;
export declare function replayable(result: TaskEvaluationResultPort, audited: boolean): boolean;
export declare class ReplayJournal {
    #private;
    constructor(path: string);
    /** Number of results served from the journal in this process. */
    get replayed(): number;
    /** Next recorded result for this key, or undefined when the evaluation must run. */
    take(key: string): TaskEvaluationResultPort | undefined;
    /** Append a freshly observed complete result; it counts as served for this process. */
    append(key: string, result: TaskEvaluationResultPort, audited: boolean): void;
}
