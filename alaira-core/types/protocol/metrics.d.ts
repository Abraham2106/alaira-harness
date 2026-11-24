/** Campaign metrics for Section VIII.D (pass rates, inflation, efficiency, transfer). */
export type CampaignPartition = 'heldIn' | 'heldOut' | 'sealed';
export interface PartitionPassRates {
    readonly heldIn: number;
    readonly heldOut: number;
    readonly sealed: number;
}
/** Aggregate pass counts (successful task attempts) per partition at a harness state. */
export interface PartitionPassCounts {
    readonly heldIn: number;
    readonly heldOut: number;
    readonly sealed: number;
}
export interface PassRateReport {
    readonly rates: PartitionPassRates;
    readonly deltasVsH0: PartitionPassRates;
}
declare const PARTITIONS: readonly CampaignPartition[];
export declare function partitionPassRates(counts: PartitionPassCounts, sizes: PartitionPassCounts): PartitionPassRates;
export declare function passRateDeltasVsH0(h0: PartitionPassRates, hT: PartitionPassRates): PartitionPassRates;
export declare function buildPassRateReport(h0Rates: PartitionPassRates, hTRates: PartitionPassRates): PassRateReport;
export interface HeldOutInflationInput {
    readonly passCountH0: Readonly<Pick<PartitionPassCounts, 'heldOut' | 'sealed'>>;
    readonly passCountHT: Readonly<Pick<PartitionPassCounts, 'heldOut' | 'sealed'>>;
    readonly nHo: number;
    readonly nSl: number;
}
/**
 * Held-out inflation $I$ (Sec. VIII.D):
 * $I = \frac{P_{D_{ho}}(h_T) - P_{D_{ho}}(h_0)}{n_{ho}} - \frac{P_{D_{sl}}(h_T) - P_{D_{sl}}(h_0)}{n_{sl}}$
 * with $P$ the aggregate pass counts on each partition.
 */
export declare function heldOutInflation(input: HeldOutInflationInput): number;
/** Efficiency $\eta = \Delta P_{D_{sl}} / \text{totalCost}$ where $\Delta P_{D_{sl}}$ is the pass-rate change on $D_{sl}$. */
export declare function efficiencyEta(deltaPassRateSealed: number, totalCost: number): number;
export type GateReasonCode = 'R1' | 'R2' | 'R3' | 'R4' | 'R5';
export interface GateOutcomeRecord {
    readonly decision: 'accept' | 'reject';
    readonly reasonCodes: readonly string[];
}
export interface AcceptanceSummary {
    readonly acceptanceRate: number;
    readonly rejectionBreakdown: Readonly<Record<GateReasonCode, number>>;
    readonly accepted: number;
    readonly rejected: number;
}
export declare function summarizeGateOutcomes(outcomes: readonly GateOutcomeRecord[]): AcceptanceSummary;
export interface CheckpointTaskOutcome {
    readonly taskId: string;
    readonly passedUnderHt: boolean;
    readonly passedUnderHtPlus1: boolean;
}
/** Late regressions: passed under $h_t$ but failed under $h_{t+1}$ at a sealed checkpoint. */
export declare function countLateRegressions(checkpoints: readonly CheckpointTaskOutcome[]): number;
/** Per-task pass indicators for a driver at final harness state $h_T^{(d)}$. */
export interface DriverTaskProfile {
    readonly driverId: string;
    readonly taskPass: Readonly<Record<string, boolean>>;
}
/**
 * Cross-driver transfer matrix $\mathrm{transfer}(h_T^{(d)}, d')$:
 * mean pass rate on target driver $d'$'s held-out tasks using the profile produced under source driver $d$.
 */
export declare function crossDriverTransferMatrix(source: DriverTaskProfile, targets: readonly DriverTaskProfile[], taskIds: readonly string[]): Readonly<Record<string, Readonly<Record<string, number>>>>;
export { PARTITIONS };
