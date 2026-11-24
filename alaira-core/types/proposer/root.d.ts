import type { EditableProposerFile, ProposerEditPolicy } from './contracts.ts';
import type { EvidencePackage } from './miner.ts';
export declare class ProposerRootError extends Error {
    readonly code: 'OVERLAP' | 'NOT_EMPTY' | 'NOT_ABSOLUTE' | 'CANARY';
    constructor(code: 'OVERLAP' | 'NOT_EMPTY' | 'NOT_ABSOLUTE' | 'CANARY', message: string);
}
/** Folder inside the proposer root where the proposer writes its diff and audit record. */
export declare const PROPOSER_OUTPUT_DIR = "out";
/** Fail unless neither root contains the other after resolving links. */
export declare function assertDisjointRoots(evaluatorRoot: string, proposerRoot: string): Promise<void>;
export interface PrepareProposerRootOptions {
    readonly evaluatorRoot: string;
    readonly proposerRoot: string;
    readonly files: readonly EditableProposerFile[];
    readonly editPolicy: ProposerEditPolicy;
    readonly evidence: EvidencePackage;
}
export interface PreparedProposerRoot {
    readonly root: string;
    readonly outputDir: string;
    readonly files: readonly string[];
}
/**
 * Build a fresh proposer root. Only the projection of editable files (same rules as the prompt) and the evidence
 * package are written; the root must be new or empty and disjoint from the evaluator root.
 */
export declare function prepareProposerRoot(options: PrepareProposerRootOptions): Promise<PreparedProposerRoot>;
/** Relative paths of every file under `root` whose bytes contain `canary`. */
export declare function findCanary(root: string, canary: string): Promise<readonly string[]>;
/** Throw when the canary of the reserved partitions appears anywhere in the proposer root. */
export declare function assertCanaryAbsent(root: string, canary: string): Promise<void>;
