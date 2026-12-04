import type { ArtifactStore, EvalRunStore, JudgePort, JudgeReply, JudgeRequest } from './ports.ts';
import type { ExecutionRecord, ProductCase, ProductSuite } from './types.ts';
export declare function rubricSource(entry: ProductCase): string;
export declare function judgeWithRetry(judge: JudgePort, request: JudgeRequest, signal: AbortSignal): Promise<JudgeReply>;
interface JudgingDeps {
    readonly judge: JudgePort;
    readonly artifacts: ArtifactStore;
    readonly store: Pick<EvalRunStore, 'resolveJudgement'>;
    readonly signal: AbortSignal;
}
export declare function resolveJudgements({ judge, artifacts, store, signal }: JudgingDeps, suite: ProductSuite, cases: readonly ProductCase[], records: readonly ExecutionRecord[]): Promise<number>;
export {};
