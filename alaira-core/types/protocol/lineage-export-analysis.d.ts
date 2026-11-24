/** Consume sanitized lineage JSONL and run labeled synthetic paired stats (not C0–C7 results). */
import type { GateOutcomeRecord } from './metrics.ts';
import { type AcceptanceSummary } from './metrics.ts';
import { type BootstrapCiOptions, type BootstrapConfidenceInterval, type HolmAdjustmentResult, type McNemarResult, type PairedTaskOutcome } from './stats.ts';
export declare const SYNTHETIC_PIPELINE_LABEL: "synthetic-fixture-not-preregistered";
export type LineageExportCandidateRecord = {
    readonly kind: 'candidate';
    readonly sequence: number;
    readonly digest: string;
    readonly decision: string;
    readonly reasonCodes: readonly string[];
    readonly roundId?: string;
    readonly candidateId?: string;
    readonly diffDigest?: string;
    readonly gateVersion?: string;
};
export type LineageExportMarkRecord = {
    readonly kind: 'verification-mark';
    readonly sequence: number;
    readonly digest: string;
    readonly artifactDigest?: string;
    readonly metricsDigest?: string;
    readonly ledgerSequence?: number;
};
export type LineageExportRecord = LineageExportCandidateRecord | LineageExportMarkRecord;
export interface ConsumedLineageExport {
    readonly records: readonly LineageExportRecord[];
    readonly candidates: readonly LineageExportCandidateRecord[];
    readonly marks: readonly LineageExportMarkRecord[];
    readonly gateOutcomes: readonly GateOutcomeRecord[];
    readonly gateSummary: AcceptanceSummary;
    readonly forbiddenHits: readonly string[];
}
/**
 * Parse product JSONL export. Does not recover held-out metrics (they are omitted by design).
 */
export declare function consumeSanitizedLineageJsonl(jsonl: string): ConsumedLineageExport;
export interface SyntheticPairedComparison {
    readonly id: string;
    readonly pairs: readonly PairedTaskOutcome[];
}
export interface SyntheticPairedStudyInput {
    readonly label: typeof SYNTHETIC_PIPELINE_LABEL;
    readonly source: 'fixture-synthetic-vectors';
    readonly notPreregistered: true;
    readonly comparisons: readonly SyntheticPairedComparison[];
    readonly bootstrap: BootstrapCiOptions;
}
export interface SyntheticPairedComparisonResult {
    readonly id: string;
    readonly mcnemar: McNemarResult;
    readonly bootstrap: BootstrapConfidenceInterval;
}
export interface SyntheticPairedStudyResult {
    readonly label: typeof SYNTHETIC_PIPELINE_LABEL;
    readonly source: 'fixture-synthetic-vectors';
    readonly notPreregistered: true;
    readonly notC0C7: true;
    readonly comparisons: readonly SyntheticPairedComparisonResult[];
    readonly holm: HolmAdjustmentResult;
}
/**
 * McNemar / bootstrap / Holm on labeled synthetic pairs. Not a preregistered study result.
 */
export declare function evaluateSyntheticPairedStudy(input: SyntheticPairedStudyInput): SyntheticPairedStudyResult;
