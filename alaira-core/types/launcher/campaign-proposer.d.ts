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
}
export declare function campaignProposer(input: CampaignInputs): (roundId: string, baseline: CampaignKernelResult, roundNumber: number) => ProposerSession;
export {};
