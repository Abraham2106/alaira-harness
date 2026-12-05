import type { EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluationResultPort, TaskEvaluatorPort } from '../../tasks/ports.ts';
import type { IsolationConfig, TaskDefinition } from '../../tasks/types.ts';
import type { DshTimeouts } from './runtime.ts';
export interface DockerDshSdkTextEvaluatorOptions {
    readonly isolation: IsolationConfig;
    /** SDK entry already present in the immutable image. */
    readonly dshBin: string;
    /** Persist this container name before creation so a host can recover it after a crash. */
    readonly reserve: (name: string) => void | Promise<void>;
    /** Ordered patches already present in the immutable image. */
    readonly imagePatches?: readonly string[];
    /** Require the exact audited composition packaged in this trusted immutable image. */
    readonly auditDeployment?: {
        readonly image: string;
        readonly dshBin: string;
        readonly imagePatches: readonly string[];
    };
    readonly turnTimeoutMs?: number;
    readonly timeouts?: DshTimeouts;
}
/** Experimental text-only evaluator using only SDK code and patches already baked into a pinned image. */
export declare class DockerDshSdkTextEvaluator implements TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, never> {
    private readonly options;
    constructor(options: DockerDshSdkTextEvaluatorOptions);
    /** Digest of the pinned image and configured process; the Docker engine itself is not attested. */
    fingerprint(): string;
    evaluate(definition: TaskDefinition, _driver: ModelDriverPort, request: EvaluationRequestPort, authority: EvaluationAuthorityPort): Promise<TaskEvaluationResultPort>;
}
