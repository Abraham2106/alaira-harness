/** Sanitized campaign control for local UI: status and start, never sealed or partition payloads. */
export declare class CampaignModeDeniedError extends Error {
    readonly code: "campaign-mode-required";
    constructor();
}
export declare class CampaignAlreadyRunningError extends Error {
    readonly code: "campaign-already-running";
    constructor();
}
export type CampaignControlStatus = {
    readonly enabled: true;
    readonly executionMode: 'campaign' | 'sealed' | 'baseline';
    readonly campaignId: string;
    readonly running: boolean;
};
export type CampaignStartReceipt = {
    readonly campaignId: string;
    readonly roundsCompleted: number;
    readonly stopReason: string;
};
