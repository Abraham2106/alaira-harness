/** Read-only UI projection over self-improving lineage APIs (no sealed partition payloads). */
import type { LedgerStore } from '../stores/ledger-store.ts';
import type { ActiveHarnessPointer } from '../userland/index.ts';
import { type ActiveProfileLineageView, type MarkLineageView, type RoundLineageView } from './campaign.ts';
export interface SelfImprovingLineagePanel {
    readonly rounds: readonly RoundLineageView[];
    readonly activeProfile: ActiveProfileLineageView | null;
    readonly marks: readonly MarkLineageView[];
}
/**
 * Payload tokens that must not appear as keys or in serialized values outside
 * allowlisted reason codes such as `dsl-checkpoint-regression`.
 */
export declare const LINEAGE_PANEL_FORBIDDEN_SUBSTRINGS: readonly ["partitionMetrics", "taskBody", "\"prompt\"", "prompts", "messages", "transcript", "heldOutTrace", "sealedTrace", "sealedTraces", "meanP", "taskText", "toolOutput", "dsl", "Dsl"];
export type LineageExportCandidateLine = {
    readonly kind: 'candidate';
    readonly sequence: number;
    readonly at: string;
    readonly previous: string;
    readonly digest: string;
    readonly roundId: string;
    readonly candidateId: string;
    readonly diffDigest: string;
    readonly decision: string;
    readonly reasonCodes: readonly string[];
    readonly gateVersion: string;
    readonly driverVersion: string;
    readonly driverFingerprint: string;
    readonly fromProfileDigest?: string;
    readonly toProfileDigest?: string;
    readonly toMarkDigest?: string;
};
export type LineageExportMarkLine = {
    readonly kind: 'verification-mark';
    readonly sequence: number;
    readonly at: string;
    readonly previous: string;
    readonly digest: string;
    readonly artifactDigest: string;
    readonly gateVersion: string;
    readonly suiteDigest: string;
    readonly metricsDigest: string;
    readonly ledgerSequence: number;
};
export type LineageExportLine = LineageExportCandidateLine | LineageExportMarkLine;
export interface SelfImprovingLineageJsonl {
    readonly jsonl: string;
    readonly records: number;
    readonly sha256: string;
}
export declare function projectSelfImprovingLineagePanel(ledger: LedgerStore, pointer: ActiveHarnessPointer): SelfImprovingLineagePanel;
/**
 * Reject leaked evaluation payloads while keeping recorded gate reason codes.
 * @param panel Projected lineage panel.
 */
export declare function assertSelfImprovingLineagePanelSanitized(panel: SelfImprovingLineagePanel): void;
/**
 * Project ledger records for Web/JSONL export: chain identity and decisions only.
 * Omits partition metrics, seeds, audit envelopes, and sealed comparison payloads.
 */
export declare function projectSelfImprovingLineageExport(ledger: LedgerStore): readonly LineageExportLine[];
/** Reject leaked evaluation payloads in an export projection. */
export declare function assertSelfImprovingLineageExportSanitized(lines: readonly LineageExportLine[]): void;
/** Canonical JSONL bytes and checksum for a sanitized lineage export. */
export declare function serializeSelfImprovingLineageJsonl(lines: readonly LineageExportLine[]): SelfImprovingLineageJsonl;
