import { type CampaignEvent } from './catalog.ts';
import type { CampaignEventSink } from './sink.ts';
export declare class JsonlEventSink implements CampaignEventSink {
    readonly path: string;
    private readonly descriptor;
    private closed;
    /** @param path Absolute file path; created with owner-only permissions, never a symbolic link. */
    constructor(path: string);
    publish(event: CampaignEvent): void;
    flush(): Promise<void>;
    close(): void;
}
