import type { TaskResult } from '../tasks/types.ts';
import type { FinalAnswerSummary, TurnClosureEvidence } from '../tasks/ports.ts';
import type { ExecutionOutcome } from './types.ts';
export interface Classification {
    readonly outcome: ExecutionOutcome;
    readonly reason: string;
}
/** Classify one deterministic verifier observation using the stable codes in evals-producto/03 §2. */
export declare function classifyResult(result: TaskResult): Classification;
/** The campaign protocol accepts only the deterministic JSON parse error on a normalized text artifact. */
export declare function classifyInvalidJsonAnswer(result: TaskResult): 'invalid-answer' | undefined;
/** Characters of the final answer kept for a held-in failure summary. */
export declare const FINAL_ANSWER_HEAD_CHARS = 120;
/** Bounded shape of a text answer: its first characters plus whether it opens like JSON or a fence. */
export declare function summarizeFinalAnswer(text: string): FinalAnswerSummary;
/**
 * Distinguish an invalid JSON answer that ended the turn as plain prose: the last generation stopped
 * without requesting tools and the answer neither opens with a brace nor a fence. The host ended the
 * turn because the message had no tool calls, so the agent's closing narration became the artifact.
 */
export declare function classifyClosureFailure(invalid: 'invalid-answer' | undefined, closure: TurnClosureEvidence | undefined, answer: FinalAnswerSummary | undefined): 'closed-with-progress-text' | undefined;
/** Classify a thrown evaluator error. Only timeout errors in the cause chain are task failures. */
export declare function classifyError(error: unknown): Classification;
