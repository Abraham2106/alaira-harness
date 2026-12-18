import type { LauncherConfig } from './config.ts';
import type { HarnessProfile, SurfaceManifest } from '../profile/types.ts';
import type { ActiveHarnessPointer, ModelHarnessProfileStore } from '../userland/index.ts';
import type { CampaignKernelResult } from '../tasks/campaign-evaluator.ts';
import type { JournalStore } from '../stores/journal-store.ts';
import { type ProposerSession } from '../proposer/contracts.ts';
interface CampaignInputs {
    readonly proposerConfig: NonNullable<LauncherConfig['run']>['proposer'];
    readonly loop: LauncherConfig['loop'];
    readonly campaignId: string;
    readonly campaignDir: string;
    readonly repo: string;
    readonly manifest: SurfaceManifest;
    readonly harnessProfile: HarnessProfile;
    readonly store: Pick<ModelHarnessProfileStore, 'reduceVerifiedArtifacts'>;
    readonly pointer: Pick<ActiveHarnessPointer, 'readCurrent'>;
    readonly journal: Pick<JournalStore, 'readSteps'>;
    readonly proposerTransport: {
        readonly endpoint: string;
        readonly apiKey: string;
    } | undefined;
    /** The evaluator's artifact check: why it would not carry `path` with `content`, or undefined when it would. */
    readonly artifactRejection?: (path: string, content: string) => string | undefined;
    /** The evaluator's whole-profile check: why it would not project these files (base profile plus patch), or undefined. */
    readonly profileRejection?: (files: Iterable<readonly [string, Buffer]>) => string | undefined;
    /** The campaign sets `run.taskTokenBudget`; without it the proposer is not shown budgetMeter, which needs one. */
    readonly taskTokenBudget?: boolean;
}
export declare function campaignProposer(input: CampaignInputs): (roundId: string, baseline: CampaignKernelResult, roundNumber: number) => ProposerSession;
export {};
