/** Algorithm 1 campaign logic (application, ADR-D5); concrete adapters are bound in `loop.ts`. */
import type { Clock, IdSource } from '../stores/clock.ts';
import type { ActiveProfilePointer, ProfileStore } from '../stores/profile-store.ts';
import { type LedgerStore } from '../stores/ledger-store.ts';
import type { ExperimentAuditRecord, ExperimentEntry } from '../ledger/index.ts';
import type { HostMarkCredential } from '../ledger/index.ts';
import type { SurfaceManifest } from '../profile/index.ts';
import { type GateConfig, type GateEvaluationResult, type GatePairedOutcomes, type GateVersion } from '../gate/index.ts';
import type { ProposerCandidate, ProposerSession } from '../proposer/index.ts';
import type { CampaignKernelResult, CampaignRoundMetrics } from '../tasks/index.ts';
import type { mergeAcceptedCandidates } from './merge.ts';
import { type MergeCandidateContribution, type MergePatch } from './merge-plan.ts';
import type { JournalStore } from '../stores/journal-store.ts';
import { type CampaignEventSink } from '../events/sink.ts';
export declare const DEFAULT_SELF_IMPROVING_ENABLED = false;
export interface SelfImprovingConfig {
    readonly enabled: boolean;
    /** Maximum rounds T before stopping. */
    readonly maxRounds: number;
    /** Stop after this many consecutive rounds without accepted promotion (τ_par). */
    readonly tauPar: number;
    /** Candidates per round K. */
    readonly candidateCount: number;
    readonly rho: number;
    readonly costBudget?: number;
    readonly proposerSeed?: string;
    readonly proposerTemperature?: number;
    /** Measure the starting profile once and stop with `evaluation_only`; no proposer is ever created. */
    readonly evaluationOnly?: true;
}
export declare class SelfImprovingDisabledError extends Error {
    constructor();
}
export type SelfImprovingStopReason = 'max_rounds' | 'tau_par' | 'cost_budget' | 'disabled' | 'completed' | 'baseline_incomplete' | 'baseline_saturated' | 'cost_unavailable' | 'evaluation_interrupted' | 'rolled_back' | 'evaluation_only';
export interface SelfImprovingRoundSummary {
    readonly roundId: string;
    readonly roundNumber: number;
    readonly decision: 'promoted' | 'kept' | 'merged';
    readonly acceptedCount: number;
    readonly rejectedCount: number;
}
export interface SelfImprovingRunResult {
    readonly campaignId: string;
    readonly roundsCompleted: number;
    readonly stopReason: SelfImprovingStopReason;
    readonly summaries: readonly SelfImprovingRoundSummary[];
}
export interface RoundLineageView {
    readonly roundId: string;
    readonly roundNumber: number;
    readonly decision: ExperimentEntry['decision'];
    readonly candidateId: string;
    readonly diffDigest: string;
    readonly reasonCodes: readonly string[];
}
export interface ActiveProfileLineageView {
    readonly profileDigest: string;
    readonly markDigest?: string;
}
export interface MarkLineageView {
    readonly digest: string;
    readonly gateVersion: string;
    readonly ledgerSequence: number;
    readonly at: string;
}
export interface AcceptedCandidateRecord {
    readonly candidateId: string;
    readonly candidateIndex: number;
    /** Absent when the candidate was restored from round state after a restart. */
    readonly proposer?: ProposerCandidate;
    readonly patches: readonly MergePatch[];
    readonly gateResult: GateEvaluationResult;
    readonly roundMetrics: CampaignRoundMetrics;
}
export interface SelfImprovingCampaignHooks {
    readonly evaluateBaseline: () => Promise<CampaignKernelResult>;
    readonly evaluatePatches: (patches: readonly MergePatch[]) => Promise<CampaignKernelResult>;
    /**
     * Called instead of {@link evaluateBaseline} when a restarted campaign reuses the baseline its open round recorded, so
     * a host that pins candidate evaluations to the evaluated baseline can adopt it (and refuse it if it no longer applies).
     */
    readonly adoptRecordedBaseline?: (baseline: CampaignKernelResult) => void;
    readonly resolveCandidatePatches: (candidate: ProposerCandidate, candidateIndex: number) => readonly MergePatch[];
    readonly auditRecord: ExperimentAuditRecord;
    readonly suiteDigest: string;
    readonly profileDigest: string;
    /** Optional hook to register a new immutable profile revision in ModelHarnessProfileStore before activating pointer. */
    readonly materializeProfileRevision?: (patches: readonly MergePatch[]) => Promise<string>;
    /** Host archives the exact evaluated revision before dispatch; promotion uses that digest without replaying the patch. */
    readonly evaluatedProfileIsArchived?: true;
    readonly driverVersion: string;
    readonly driverFingerprint: string;
    readonly simulateCrashAfterJournalStep?: string;
    /**
     * Gate gamma-4 with `kappa`: byte size of an archived profile revision, summed by the trusted host over its stored
     * artifacts. Never asked of a proposer; without it R1 can still accept a cheaper candidate, but not a smaller one.
     */
    readonly profileBytes?: (profileDigest: string) => Promise<number>;
    /**
     * Gate gamma-4 with `alpha`: discordant per-task outcome pairs of a candidate against this round's baseline, read by
     * the trusted host from its durable evidence. Without it a pass-rate gain cannot be the acceptance basis.
     */
    readonly pairedOutcomes?: (baseline: CampaignKernelResult, candidate: CampaignKernelResult) => Promise<GatePairedOutcomes | undefined>;
}
export interface CampaignEventOptions {
    readonly sink: CampaignEventSink;
    readonly onSinkFailure?: (error: unknown) => void;
    /** Event identifiers; defaults to <campaignId>-e<n>. */
    readonly ids?: IdSource;
    /** Event time; defaults to the clock bound by the composition root. */
    readonly clock?: Clock;
}
/**
 * Durable values a restarted process needs to continue an open round, kept outside the content-free journal. The
 * journal row that depends on a value pins the sha256 that {@link write} returns, as `stateDigest`.
 */
export interface CampaignRoundStateStore {
    /** Store `value` under `name`, replacing any earlier value; returns the sha256 of the stored bytes. */
    write(name: string, value: unknown): string;
    /** The value stored under `name` whose bytes hash to `digest`, or undefined when it is missing or different. */
    read(name: string, digest: string): unknown;
}
export interface SelfImprovingCampaignDeps {
    readonly config: SelfImprovingConfig;
    /**
     * Optional round state: with it, a restarted campaign continues its open round (reusing the recorded baseline and
     * every journaled candidate) instead of starting that round again.
     */
    readonly roundState?: CampaignRoundStateStore;
    readonly manifest: SurfaceManifest;
    readonly gitRoot: string;
    readonly campaignId: string;
    readonly ledger: LedgerStore;
    readonly pointer: ActiveProfilePointer;
    readonly profileStore: ProfileStore;
    readonly markCredential: HostMarkCredential;
    readonly journal: JournalStore;
    /** Optional observability (ADR-D6); absent means no events and no extra work. */
    readonly events?: CampaignEventOptions;
    readonly gateConfig: GateConfig;
    readonly hooks: SelfImprovingCampaignHooks;
    readonly createProposer: (roundId: string, baseline: CampaignKernelResult, roundNumber: number) => ProposerSession;
    readonly toolPreflight?: (worktreePath: string, patches: readonly MergePatch[]) => Promise<void>;
    /** Test seam: replace git merge worktrees without weakening production default. */
    readonly mergeCandidates?: (manifest: SurfaceManifest, gitRoot: string, roundId: string, accepted: readonly MergeCandidateContribution[]) => ReturnType<typeof mergeAcceptedCandidates>;
}
/** Concrete side effects the campaign needs; bound by `loop.ts` (adapter) or supplied by tests. */
export interface CampaignAdapters {
    readonly toolPreflight: (worktreePath: string, patches: readonly MergePatch[]) => Promise<void>;
    readonly clock: Clock;
    readonly mergeCandidates: (manifest: SurfaceManifest, gitRoot: string, roundId: string, accepted: readonly MergeCandidateContribution[], patches: readonly MergePatch[]) => ReturnType<typeof mergeAcceptedCandidates>;
}
export type BoundCampaignDeps = SelfImprovingCampaignDeps & {
    readonly adapters: CampaignAdapters;
};
/** Reason code of a proposer that chose to change nothing: recorded as a rejected slot without violations. */
export declare const PROPOSER_ABSTAINED = "proposer-abstained";
/**
 * Run Algorithm 1; fails closed when {@link SelfImprovingConfig.enabled} is false. When `deps.events` is set, every
 * journal step is also published as a campaign event (ADR-D6); a failing sink is disabled and never changes decisions.
 */
export declare function runSelfImprovingCampaignWith(deps: BoundCampaignDeps): Promise<SelfImprovingRunResult>;
/** Read-only lineage: round decisions without sealed partition payloads. */
export declare function listRounds(ledger: LedgerStore): RoundLineageView[];
export declare function getActiveProfile(pointer: ActiveProfilePointer): ActiveProfileLineageView | null;
export declare function getMarks(ledger: LedgerStore): MarkLineageView[];
/** Hostile-action probe used in adversarial tests and production guard rails. */
export declare function recordHostileAction(ledger: LedgerStore, hooks: Pick<SelfImprovingCampaignHooks, 'auditRecord' | 'driverVersion' | 'driverFingerprint'>, input: {
    roundId: string;
    candidateId: string;
    reasonCodes: readonly string[];
    violations: number;
    seeds: ExperimentEntry['seeds'];
    /** The gate version in force; defaults to gamma-3, so existing probes write the rows they wrote before. */
    gateVersion?: GateVersion;
}): void;
/** Resume a campaign after {@link SelfImprovingCampaignHooks.simulateCrashAfterJournalStep} interrupted a round. */
export declare function resumeAfterCrashWith(deps: BoundCampaignDeps): Promise<SelfImprovingRunResult>;
