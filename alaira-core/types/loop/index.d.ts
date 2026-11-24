export { DEFAULT_SELF_IMPROVING_ENABLED, SelfImprovingDisabledError, getActiveProfile, getMarks, listRounds, recordHostileAction, resumeAfterCrash, runSelfImprovingCampaign, type ActiveProfileLineageView, type MarkLineageView, type RoundLineageView, type SelfImprovingCampaignDeps, type SelfImprovingCampaignHooks, type SelfImprovingConfig, type SelfImprovingRunResult, type SelfImprovingRoundSummary, type SelfImprovingStopReason, } from './loop.ts';
export type { SealedRegressionCheck, SealedRegressionDecision } from './sealed-regression.ts';
export { SelfImprovingJournal, journalGenesisDigest, type JournalResumeState, type JournalStepName, type JournalStepRecord, } from './journal.ts';
export { mergeAcceptedCandidates, selectBestSingleCandidate, type MergeBuildResult, type MergeCandidateContribution, type MergePatch, } from './merge.ts';
export { CampaignAlreadyRunningError, CampaignModeDeniedError, type CampaignControlStatus, type CampaignStartReceipt, } from './campaign-control.ts';
export { assertSelfImprovingLineageExportSanitized, assertSelfImprovingLineagePanelSanitized, LINEAGE_PANEL_FORBIDDEN_SUBSTRINGS, projectSelfImprovingLineageExport, projectSelfImprovingLineagePanel, serializeSelfImprovingLineageJsonl, type LineageExportLine, type SelfImprovingLineageJsonl, type SelfImprovingLineagePanel, } from './lineage-panel.ts';
export declare const DEFAULT_SELF_IMPROVING_CONFIG: Readonly<{
    enabled: false;
    maxRounds: number;
    tauPar: number;
    candidateCount: number;
    rho: number;
}>;
