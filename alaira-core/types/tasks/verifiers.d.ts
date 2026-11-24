import type { NormalizedArtifact } from './artifact.ts';
import type { TaskCheck, TaskDefinition } from './types.ts';
/**
 * Apply the task's declared verifier to an already normalized artifact.
 * @param definition Parsed task definition.
 * @param artifact Normalized candidate artifact.
 * @returns Checks in deterministic order.
 */
export declare function verify(definition: TaskDefinition, artifact: NormalizedArtifact): readonly TaskCheck[];
