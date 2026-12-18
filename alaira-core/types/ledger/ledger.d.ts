import type { LedgerStore } from '../stores/ledger-store.ts';
import { type Infer } from '../schema.ts';
declare const ExperimentAuditRecord: import("../schema.ts").Schema<{
    at: string;
    driverId: string;
    native: {
        device?: string;
        engine: string;
        modelDigest?: string;
        version: string;
    };
    origin: "evaluation" | "local" | "remote";
    phase: "cancelled" | "completed" | "failed" | "started" | "timeout";
    runId: string;
    usage?: {
        inputTokens: number;
        latencyMs: number;
        outputTokens: number;
    };
}>;
declare const PartitionMetrics: import("../schema.ts").Schema<{
    heldIn: {
        cost: number;
        meanP: number;
        violations: number;
    };
    heldOut: {
        cost: number;
        meanP: number;
        violations: number;
    };
}>;
declare const ExperimentEntry: import("../schema.ts").Schema<{
    acceptBasis?: "gain" | "simpler-or-cheaper";
    auditRecord: {
        at: string;
        driverId: string;
        native: {
            device?: string;
            engine: string;
            modelDigest?: string;
            version: string;
        };
        origin: "evaluation" | "local" | "remote";
        phase: "cancelled" | "completed" | "failed" | "started" | "timeout";
        runId: string;
        usage?: {
            inputTokens: number;
            latencyMs: number;
            outputTokens: number;
        };
    };
    candidateId: string;
    decision: "accept" | "keep" | "reject" | "rollback";
    diffDigest: string;
    driverFingerprint: string;
    driverVersion: string;
    gateEvidence?: {
        baselineCost: {
            complete: boolean;
            total: number;
        };
        baselineProfileBytes?: number;
        candidateCost: {
            complete: boolean;
            total: number;
        };
        candidateProfileBytes?: number;
        costAnchor: {
            complete: boolean;
            total: number;
        };
        pairedOutcomes?: {
            improved: number;
            worsened: number;
        };
    };
    gateVersion: string;
    partitionMetrics: {
        heldIn: {
            cost: number;
            meanP: number;
            violations: number;
        };
        heldOut: {
            cost: number;
            meanP: number;
            violations: number;
        };
    };
    reasonCodes: string[];
    roundId: string;
    sealedDecision?: {
        baselineCheckpointId: string;
        baselineReceiptDigest: string;
        candidateCheckpointId: string;
        candidateReceiptDigest: string;
        checkId: string;
        lateRegressions: number;
        policyDigest: string;
    };
    seeds: {
        heldIn: string;
        heldOut: string;
        sealed: string;
    };
    transition?: {
        fromProfileDigest: string;
        toMarkDigest?: string;
        toProfileDigest: string;
    };
}>;
declare const VerificationMarkBody: import("../schema.ts").Schema<{
    artifactDigest: string;
    gateVersion: string;
    ledgerSequence: number;
    metricsDigest: string;
    suiteDigest: string;
}>;
declare const PayloadSchema: import("../schema.ts").Schema<{
    entry: {
        acceptBasis?: "gain" | "simpler-or-cheaper";
        auditRecord: {
            at: string;
            driverId: string;
            native: {
                device?: string;
                engine: string;
                modelDigest?: string;
                version: string;
            };
            origin: "evaluation" | "local" | "remote";
            phase: "cancelled" | "completed" | "failed" | "started" | "timeout";
            runId: string;
            usage?: {
                inputTokens: number;
                latencyMs: number;
                outputTokens: number;
            };
        };
        candidateId: string;
        decision: "accept" | "keep" | "reject" | "rollback";
        diffDigest: string;
        driverFingerprint: string;
        driverVersion: string;
        gateEvidence?: {
            baselineCost: {
                complete: boolean;
                total: number;
            };
            baselineProfileBytes?: number;
            candidateCost: {
                complete: boolean;
                total: number;
            };
            candidateProfileBytes?: number;
            costAnchor: {
                complete: boolean;
                total: number;
            };
            pairedOutcomes?: {
                improved: number;
                worsened: number;
            };
        };
        gateVersion: string;
        partitionMetrics: {
            heldIn: {
                cost: number;
                meanP: number;
                violations: number;
            };
            heldOut: {
                cost: number;
                meanP: number;
                violations: number;
            };
        };
        reasonCodes: string[];
        roundId: string;
        sealedDecision?: {
            baselineCheckpointId: string;
            baselineReceiptDigest: string;
            candidateCheckpointId: string;
            candidateReceiptDigest: string;
            checkId: string;
            lateRegressions: number;
            policyDigest: string;
        };
        seeds: {
            heldIn: string;
            heldOut: string;
            sealed: string;
        };
        transition?: {
            fromProfileDigest: string;
            toMarkDigest?: string;
            toProfileDigest: string;
        };
    };
    kind: "candidate";
} | {
    kind: "verification-mark";
    mark: {
        artifactDigest: string;
        gateVersion: string;
        ledgerSequence: number;
        metricsDigest: string;
        suiteDigest: string;
    };
}>;
declare const RecordSchema: import("../schema.ts").Schema<{
    at: string;
    digest: string;
    payload: {
        entry: {
            acceptBasis?: "gain" | "simpler-or-cheaper";
            auditRecord: {
                at: string;
                driverId: string;
                native: {
                    device?: string;
                    engine: string;
                    modelDigest?: string;
                    version: string;
                };
                origin: "evaluation" | "local" | "remote";
                phase: "cancelled" | "completed" | "failed" | "started" | "timeout";
                runId: string;
                usage?: {
                    inputTokens: number;
                    latencyMs: number;
                    outputTokens: number;
                };
            };
            candidateId: string;
            decision: "accept" | "keep" | "reject" | "rollback";
            diffDigest: string;
            driverFingerprint: string;
            driverVersion: string;
            gateEvidence?: {
                baselineCost: {
                    complete: boolean;
                    total: number;
                };
                baselineProfileBytes?: number;
                candidateCost: {
                    complete: boolean;
                    total: number;
                };
                candidateProfileBytes?: number;
                costAnchor: {
                    complete: boolean;
                    total: number;
                };
                pairedOutcomes?: {
                    improved: number;
                    worsened: number;
                };
            };
            gateVersion: string;
            partitionMetrics: {
                heldIn: {
                    cost: number;
                    meanP: number;
                    violations: number;
                };
                heldOut: {
                    cost: number;
                    meanP: number;
                    violations: number;
                };
            };
            reasonCodes: string[];
            roundId: string;
            sealedDecision?: {
                baselineCheckpointId: string;
                baselineReceiptDigest: string;
                candidateCheckpointId: string;
                candidateReceiptDigest: string;
                checkId: string;
                lateRegressions: number;
                policyDigest: string;
            };
            seeds: {
                heldIn: string;
                heldOut: string;
                sealed: string;
            };
            transition?: {
                fromProfileDigest: string;
                toMarkDigest?: string;
                toProfileDigest: string;
            };
        };
        kind: "candidate";
    } | {
        kind: "verification-mark";
        mark: {
            artifactDigest: string;
            gateVersion: string;
            ledgerSequence: number;
            metricsDigest: string;
            suiteDigest: string;
        };
    };
    previous: string;
    sequence: number;
    version: 1;
}>;
export type ExperimentAuditRecord = Infer<typeof ExperimentAuditRecord>;
export type PartitionMetrics = Infer<typeof PartitionMetrics>;
export type ExperimentEntry = Infer<typeof ExperimentEntry>;
export type VerificationMarkBody = Infer<typeof VerificationMarkBody>;
export type ExperimentPayload = Infer<typeof PayloadSchema>;
export type ExperimentRecord = Infer<typeof RecordSchema>;
/** Validate a retained/prepared candidate summary at a durable boundary. */
export declare function parseExperimentEntry(value: unknown): ExperimentEntry;
export declare function canonicalVerificationMarkDigest(body: VerificationMarkBody): string;
/** Host-owned append ledger; callers never receive its connection or mutation primitives. */
type Tip = Pick<ExperimentRecord, 'sequence' | 'digest'>;
export declare class ExperimentLedger implements LedgerStore {
    #private;
    private readonly path;
    private readonly maximum;
    private closed;
    private constructor();
    /**
     * Open one append-only schema, rejecting incompatible versions and corrupted retained records.
     * @param path Absolute owner-controlled file path; never a path supplied by a model.
     * @param maximum Maximum retained records before admission fails closed.
     */
    static open(path: string, maximum: number): Promise<ExperimentLedger>;
    /**
     * Append a round/candidate entry without prompts or partition task contents.
     * @param entry Host-authored experiment summary; extra fields and traces are rejected.
     * @param expectedTip Optional hash required to match the ledger tip inside the write transaction.
     */
    appendCandidate(entry: ExperimentEntry, expectedTip?: string): ExperimentRecord;
    /** Append a verification-mark payload envelope after host credential checks elsewhere. */
    appendVerificationMarkPayload(mark: VerificationMarkBody, expectedTip?: string): ExperimentRecord;
    /**
     * Append acceptance and its mark in one transaction, relative to the prepared ledger tip.
     * @param entry Host-authorized accepted evaluation.
     * @param input Mark fields before the candidate's sequence is assigned.
     * @param expectedTip Digest observed when the promotion was prepared; concurrent changes refuse the commit.
     * @returns The committed mark body and exact ledger tip; a failed transaction cannot publish only the acceptance.
     */
    appendAcceptanceWithMark(entry: ExperimentEntry, input: Omit<VerificationMarkBody, 'ledgerSequence'>, expectedTip: string): {
        readonly body: VerificationMarkBody;
        readonly tip: string;
    };
    /** Hold SQLite's writer reservation until the synchronous pointer publication ends. */
    holdCurrentTip(expectedTip: string): Disposable;
    /** Observe a verified committed tip. This observation is not a writer reservation. */
    readTip(): Readonly<Tip>;
    private dataVersion;
    private assertSchema;
    /** In a write transaction the version and checked schema cannot be superseded externally. */
    private verifiedWriteTip;
    private rememberTip;
    private appendPrepared;
    private append;
    /**
     * Validate and return retained records; gaps, altered content or unsupported schema fail closed.
     */
    read(): ExperimentRecord[];
    private snapshot;
    private scan;
    /** Export one verified snapshot beside the database through the trusted host capability only. */
    exportSnapshot(name: string): Promise<{
        records: number;
        sha256: string;
    }>;
    close(): void;
    private assertOpen;
}
export {};
