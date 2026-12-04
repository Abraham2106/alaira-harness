import type { EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluationResultPort, TaskEvaluatorPort } from '../../tasks/ports.ts';
import type { TaskDefinition, TaskResult } from '../../tasks/types.ts';
import { type OpenRouterCompletion, type OpenRouterRequest } from './client.ts';
export interface OpenRouterTaskEvaluatorOptions {
    readonly maxTokens: number;
    readonly apiKey: () => string | undefined;
    /** Test seams; production uses the OpenRouter client and the verifier child. */
    readonly complete?: (request: OpenRouterRequest) => Promise<OpenRouterCompletion>;
    readonly verify?: (definition: TaskDefinition, artifact: unknown, signal: AbortSignal) => Promise<TaskResult>;
}
/** System message built from the profile patch: every prompt file, sorted by path. */
export declare function systemPromptFromPatch(patchPath: string): string;
/** Artifact for the verifier: text tasks take the reply as is; file tasks take its `files` object. */
export declare function artifactFromReply(definition: TaskDefinition, text: string): unknown;
export declare class OpenRouterTaskEvaluator implements TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, {
    readonly patches?: readonly string[];
}> {
    #private;
    constructor(options: OpenRouterTaskEvaluatorOptions);
    fingerprint(): string;
    evaluate(definition: TaskDefinition, _driver: ModelDriverPort, request: EvaluationRequestPort, authority: EvaluationAuthorityPort, options?: {
        readonly patches?: readonly string[];
    }): Promise<TaskEvaluationResultPort>;
}
