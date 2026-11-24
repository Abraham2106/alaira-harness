import { type LauncherConfig } from './config.ts';
export interface LauncherOutput {
    readonly code: number;
    readonly lines: readonly string[];
}
export interface CampaignPlan {
    readonly campaignId: string;
    readonly enabled: boolean;
    readonly journal: string;
    readonly ledger: string;
    readonly events: string | null;
    readonly manifest: string;
    readonly proposerRoot: string;
    readonly host: string;
    readonly model: string;
    readonly gpuLock: {
        readonly path: string;
        readonly held: boolean;
    };
}
export declare function planCampaign(config: LauncherConfig): CampaignPlan;
export declare function main(argv: readonly string[]): Promise<LauncherOutput>;
