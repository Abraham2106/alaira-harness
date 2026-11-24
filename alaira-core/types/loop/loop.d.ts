import { type SelfImprovingCampaignDeps, type SelfImprovingRunResult } from './campaign.ts';
export * from './campaign.ts';
/** Run Algorithm 1; fails closed when self-improvement is disabled. See {@link runSelfImprovingCampaignWith}. */
export declare function runSelfImprovingCampaign(deps: SelfImprovingCampaignDeps): Promise<SelfImprovingRunResult>;
/** Resume after a crash with the default adapters bound. */
export declare function resumeAfterCrash(deps: SelfImprovingCampaignDeps): Promise<SelfImprovingRunResult>;
