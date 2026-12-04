import type { JudgePort, JudgeReply, JudgeRequest } from '../../evals/ports.ts';
export declare class LoopbackJudge implements JudgePort {
    private readonly model;
    private readonly weightsDigest?;
    readonly identity: string;
    private readonly baseUrl;
    constructor(baseUrl: string, provider: string, model: string, weightsDigest?: string | undefined);
    fingerprint(): string;
    judge(request: JudgeRequest, signal: AbortSignal): Promise<JudgeReply>;
}
