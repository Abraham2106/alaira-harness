import type { EvaluationWorkspaceSession } from './evaluation-session.ts';
/** Durable fixture/candidate map for one evaluation. Paths stay relative task paths. */
export declare class NativeEvaluationSession implements EvaluationWorkspaceSession {
    private readonly files;
    private closed;
    private constructor();
    /** Seed fixture bytes; candidate writes stay in this map until close. */
    static open(fixtures: Readonly<Record<string, string>>): NativeEvaluationSession;
    readFile(path: string, signal?: AbortSignal): Promise<string | undefined>;
    writeFile(path: string, text: string, signal?: AbortSignal): Promise<void>;
    close(): Promise<{
        cleanupConfirmed: boolean;
    }>;
}
