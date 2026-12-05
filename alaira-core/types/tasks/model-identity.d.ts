/** Campaign model identity facts and the campaign suite error, shared by the evaluator and sealed receipts. Pure. */
import type { DriverModelIdentity } from './ports.ts';
export declare class CampaignSuiteError extends Error {
    readonly code: 'BACKEND_DRIFT' | 'INVALID_REPETITIONS' | 'CAMPAIGN_INCOMPLETE';
    constructor(code: CampaignSuiteError['code'], message: string);
}
export type CampaignModelIdentity = DriverModelIdentity | Readonly<{
    source: 'requested-only';
}>;
/** Compare the exact normalized scalar fields, independent of property order. */
export declare function matchesCampaignModelIdentity(pinned: CampaignModelIdentity, observed: CampaignModelIdentity): boolean;
/** Validate bounded identity facts; never infer a weight digest from a model alias. */
export declare function normalizeCampaignModelIdentity(raw: unknown): CampaignModelIdentity;
