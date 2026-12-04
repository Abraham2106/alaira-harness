import type { Clock } from '../stores/clock.ts';
import { type ModelDriverPort } from '../tasks/ports.ts';
import type { ArtifactStore, EvalRunStore, ProductAuthority, ProductEvaluator } from './ports.ts';
import type { EvalSplit, ExecutionRecord, ProductSuite, RunContext, Variant } from './types.ts';
export interface RunnerDeps {
    readonly evaluator: ProductEvaluator;
    readonly store: EvalRunStore;
    readonly artifacts: ArtifactStore;
    readonly clock: Clock;
    readonly driver: ModelDriverPort;
    readonly authority: ProductAuthority;
}
export interface RunPlan {
    readonly context: RunContext;
    readonly suite: ProductSuite;
    readonly split: EvalSplit;
    readonly onlySmoke: boolean;
    readonly variant: Variant;
    readonly patches: readonly string[];
    readonly phase: 'execute' | 'judge' | 'all';
}
/** Calibration can be recorded after execution and binds to the already-declared judge. */
export declare function runContextDigest(context: RunContext): string;
/** Execute serially. A cancellation leaves the in-flight key reserved for the next invocation. */
export declare function runProductEval(deps: RunnerDeps, plan: RunPlan): Promise<readonly ExecutionRecord[]>;
