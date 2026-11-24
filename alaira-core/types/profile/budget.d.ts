import type { CandidateChangedFile, DiffBudget, SurfaceManifest } from './types.ts';
export declare const DEFAULT_DIFF_BUDGET: DiffBudget;
/** Parse presupuesto B from host config; missing fields use secure defaults. */
export declare function parseDiffBudget(value: unknown): DiffBudget;
/** Enforce |δ| ≤ B on a batch of changed files (counts and byte totals). */
export declare function enforceDiffBudget(manifest: SurfaceManifest, changedFiles: readonly CandidateChangedFile[]): string | undefined;
