import type { CampaignRoundStateStore } from './campaign.ts';
export declare class FileRoundStateStore implements CampaignRoundStateStore {
    #private;
    constructor(dir: string);
    write(name: string, value: unknown): string;
    read(name: string, digest: string): unknown;
}
