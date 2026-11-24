/**
 * Campaign report (ADR-D6, docs/proyecto/04 §8): a Markdown document with the eight required sections, built offline
 * from the event log, the ledger, the run manifest and `explain` lineages. Pure; no task or model content can appear
 * because none of the inputs carry it.
 */
import type { ExperimentRecord } from '../ledger/ledger.ts';
import type { ProfileLineage } from '../loop/explain.ts';
import type { CampaignEvent } from './catalog.ts';
import type { RunManifest } from './manifest.ts';
export interface CampaignReportInput {
    readonly campaignId: string;
    readonly goal: string;
    readonly events: readonly CampaignEvent[];
    readonly ledger: readonly ExperimentRecord[];
    readonly manifest: RunManifest | null;
    readonly profileBefore: string | null;
    readonly profileAfter: string | null;
    readonly lineages: readonly ProfileLineage[];
    readonly exporters: readonly string[];
}
export declare const REPORT_SECTIONS: readonly ["Resumen", "Manifiesto de corrida", "Rondas", "Candidatos aceptados", "Costos", "Seguridad", "Limitaciones", "Destinos de exportación"];
export declare function renderCampaignReport(input: CampaignReportInput): string;
