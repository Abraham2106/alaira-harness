import type { EvaluationRequestPort, ModelDriverPort, TaskEvaluatorPort } from '../tasks/ports.ts';
import { type SelfImprovingRunResult } from '../loop/loop.ts';
import { type CampaignEventSink } from '../events/sink.ts';
import type { LauncherConfig } from './config.ts';
export interface CampaignRunOutput {
    readonly result: SelfImprovingRunResult;
    readonly campaignDir: string;
    readonly manifestDigest: string;
    readonly eventsPath: string;
    readonly reportPath: string;
    readonly profileBefore: string;
    readonly profileAfter: string;
}
export declare const PROFILE_PATCH_FORMAT = "alaira-profile-v0";
/** Composition seams for tests and future hosts; production uses the DSH SDK evaluator. */
export interface CampaignRunSeams {
    readonly evaluator?: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, {
        readonly patches?: readonly string[];
    }>;
    /** Extra event sinks (exporters such as alaira-otel), each guarded so a failure never reaches the campaign. */
    readonly sinks?: readonly CampaignEventSink[];
}
/** Run one campaign described by `config`. Refuses unless `enabled: true` and a `run` block are present. */
export declare function runCampaignFromConfig(config: LauncherConfig, seams?: CampaignRunSeams): Promise<CampaignRunOutput>;
