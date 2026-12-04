import type { TaskResult } from '../tasks/types.ts';
import type { ExecutionOutcome } from './types.ts';
export interface Classification {
    readonly outcome: ExecutionOutcome;
    readonly reason: string;
}
/** Classify one deterministic verifier observation using the stable codes in evals-producto/03 §2. */
export declare function classifyResult(result: TaskResult): Classification;
/** Classify a thrown evaluator error. Only timeout errors in the cause chain are task failures. */
export declare function classifyError(error: unknown): Classification;
