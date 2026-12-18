/**
 * `explain(profileDigest)` (ADR-D6, docs/proyecto/04 §7.1): walk back from an active profile to the evidence that
 * produced it — mark, ledger acceptance, gate decision, candidate and baseline evaluations, per-task observations,
 * diff, proposer audit and the failure signature it targeted. Read-only over the stores; never returns task content.
 * Every link that cannot be found is named in `gaps`, so a lineage is either complete or says exactly where it breaks.
 */
import type { ExperimentEntry, VerificationMarkBody } from '../ledger/ledger.ts';
import { evaluationEfficiency } from './campaign-cost.ts';
import type { EvidenceStore } from '../stores/evidence-store.ts';
import type { JournalStore } from '../stores/journal-store.ts';
import type { LedgerStore } from '../stores/ledger-store.ts';
export interface EvaluationLineage {
    readonly evaluationId: string | null;
    readonly metrics: unknown;
    readonly observations: {
        readonly total: number;
        readonly passed: number;
        readonly failed: number;
    } | null;
    /** Report-only: tokens per solved task by partition and pass counts by task family. Null without evidence. */
    readonly efficiency: ReturnType<typeof evaluationEfficiency> | null;
}
export interface ProfileLineage {
    readonly profileDigest: string;
    readonly complete: boolean;
    readonly gaps: readonly string[];
    readonly mark: (VerificationMarkBody & {
        readonly ledgerRecordSequence: number;
    }) | null;
    readonly acceptance: Pick<ExperimentEntry, 'roundId' | 'candidateId' | 'diffDigest' | 'decision' | 'reasonCodes' | 'gateVersion' | 'partitionMetrics'> | null;
    readonly campaign: {
        readonly campaignId: string;
        readonly roundNumber: number;
    } | null;
    readonly gate: {
        readonly decision: string;
        readonly reasonCodes: readonly string[];
        readonly deltas: unknown;
    } | null;
    readonly candidateEvaluation: EvaluationLineage | null;
    readonly baselineEvaluation: EvaluationLineage | null;
    readonly diff: {
        readonly digest: string;
        readonly matchesLedger: boolean;
    } | null;
    readonly audit: {
        readonly targetSignature: string;
        readonly surface: string;
        readonly expectedEffect: string;
        readonly regressionRisks: readonly string[];
    } | null;
    readonly targetSignature: {
        readonly signatureKey: string;
        readonly taskIds: readonly string[];
        readonly occurrences: number;
    } | null;
    /** Expected effect against what was measured: target-signature tasks that failed in the baseline and passed after. */
    readonly effect: {
        readonly targetTasks: number;
        readonly fixed: readonly string[];
        readonly stillFailing: readonly string[];
    } | null;
}
export interface ExplainSources {
    readonly ledger: LedgerStore;
    readonly journal: JournalStore;
    readonly evidence?: EvidenceStore;
}
/** Explain how `profileDigest` became active. Uses the most recent verification mark for that digest. */
export declare function explain(profileDigest: string, sources: ExplainSources): ProfileLineage;
