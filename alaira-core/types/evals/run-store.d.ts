import type { CandidateArtifact } from '../tasks/types.ts';
import type { ArtifactStore, EvalRunStore } from './ports.ts';
import type { ExecutionKey, ExecutionRecord } from './types.ts';
export declare class SqliteEvalRunStore implements EvalRunStore {
    private readonly db;
    constructor(path: string);
    private transaction;
    openRun(runId: string, contextDigest: string): void;
    assertRun(runId: string, contextDigest: string): void;
    reserve(key: ExecutionKey): {
        readonly abandonedAttempts: number;
    };
    settle(record: ExecutionRecord): void;
    resolveJudgement(record: ExecutionRecord): void;
    reopen(key: ExecutionKey): void;
    get(key: ExecutionKey): ExecutionRecord | null;
    list(runId: string): readonly ExecutionRecord[];
    countTestQuery(suiteHash: string, runId: string): number;
    testQueryCount(suiteHash: string): number;
    close(): void;
}
export declare class FileArtifactStore implements ArtifactStore {
    private readonly directory;
    constructor(directory: string);
    private filePath;
    put(hash: string, artifact: CandidateArtifact): void;
    get(hash: string): CandidateArtifact | null;
}
