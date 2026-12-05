import type { TaskCatalog } from './catalog.ts';
import type { TaskDefinition, TaskModality } from './types.ts';
/** Default fraction of each modality bucket assigned to each partition (must sum to 1). */
export declare const DEFAULT_PARTITION_RATIOS: Readonly<{
    heldIn: 0.5;
    heldOut: 0.25;
    sealed: 0.25;
}>;
/** Partition name used in split hashes and visibility policy. */
export type PartitionName = 'heldIn' | 'heldOut' | 'sealed';
/** Content-free task reference stored in an immutable split. */
export interface TaskPartitionRef {
    readonly id: string;
    readonly version: string;
    readonly modality: TaskModality;
    readonly manifestHash: string;
}
/** One partition bucket with a digest over its ordered membership. */
export interface TaskPartitionSet {
    readonly name: PartitionName;
    readonly hash: string;
    readonly tasks: readonly TaskPartitionRef[];
}
/** Full Din / Dho / Dsl split derived from catalog, seed and modality stratification. */
export interface TaskPartitionSplit {
    readonly catalogHash: string;
    readonly seed: string;
    readonly seedHash: string;
    readonly ratios: Readonly<{
        heldIn: number;
        heldOut: number;
        sealed: number;
    }>;
    readonly heldIn: TaskPartitionSet;
    readonly heldOut: TaskPartitionSet;
    readonly sealed: TaskPartitionSet;
    /** SHA-256 over heldIn, heldOut and sealed partition hashes. */
    readonly splitsHash: string;
}
/** Caller-supplied seed and optional ratio overrides. */
export interface PartitionSplitOptions {
    readonly seed: string;
    readonly ratios?: Readonly<{
        heldIn: number;
        heldOut: number;
        sealed: number;
    }>;
}
/** Stable error for partition and visibility failures. */
export declare class PartitionSuiteError extends Error {
    readonly code: 'INVALID_RATIOS' | 'VISIBILITY_DENIED' | 'PARTITION_NOT_FOUND';
    constructor(code: PartitionSuiteError['code'], message: string);
}
/**
 * Split a catalog into held-in, held-out and sealed sets with immutable digests.
 * @param catalog Frozen task catalog.
 * @param options Deterministic seed and optional ratio overrides.
 * @returns Stratified split with per-partition and combined hashes.
 */
export declare function splitTaskCatalog(catalog: TaskCatalog, options: PartitionSplitOptions): TaskPartitionSplit;
/**
 * Resolve a partition reference to a catalog definition for kernel-only evaluation.
 * @param catalog Catalog that produced the split.
 * @param ref Content-free partition member.
 */
export declare function resolvePartitionTask(catalog: TaskCatalog, ref: TaskPartitionRef): TaskDefinition;
/**
 * Reject proposer reads of held-out or sealed task identifiers or bodies.
 * @param split Frozen split.
 * @param partition Partition a proposer attempted to read.
 */
export declare function assertProposerPartitionBoundary(_split: TaskPartitionSplit, partition: PartitionName): void;
/**
 * Return the canonical split for a catalog, seed and stored ratios; detached inputs must match every member.
 * @param catalog Immutable producer; fast reuse requires this exact catalog instance.
 * @param input Owned split or serialized copy whose claimed ordering and hashes are not trusted.
 * @returns A frozen split with no caller-controlled aliases.
 */
export declare function verifiedTaskPartitionSplit(catalog: TaskCatalog, input: TaskPartitionSplit): TaskPartitionSplit;
