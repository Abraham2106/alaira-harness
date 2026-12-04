import type { EvaluationRequestPort, ModelDriverPort, TaskEvaluationResultPort } from '../../tasks/ports.ts';
import type { TaskDefinition } from '../../tasks/types.ts';
import type { ProductAuthority, ProductEvaluateOptions, ProductEvaluator } from '../../evals/ports.ts';
export declare class LoopbackProductEvaluator implements ProductEvaluator {
    private readonly profile;
    private readonly timeoutMs;
    readonly baseUrl: string;
    constructor(baseUrl: string, profile: string, timeoutMs: number);
    fingerprint(): string;
    evaluate(definition: TaskDefinition, _driver: ModelDriverPort, request: EvaluationRequestPort, authority: ProductAuthority, options?: ProductEvaluateOptions): Promise<TaskEvaluationResultPort>;
}
