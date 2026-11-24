import type { LedgerStore } from '../stores/ledger-store.ts';
import { type Infer } from '../schema.ts';
declare const ExperimentAuditRecord: import("../schema.ts").Schema<{
    runId: string;
    driverId: string;
    origin: "local" | "remote" | "evaluation";
    phase: "completed" | "started" | "failed" | "cancelled" | "timeout";
    at: string;
    native: {
        engine: string;
        version: string;
        modelDigest?: string;
        device?: string;
    };
    usage?: {
        inputTokens: number;
        outputTokens: number;
        latencyMs: number;
    };
}>;
declare const PartitionMetrics: import("../schema.ts").Schema<{
    heldIn: {
        meanP: number;
        cost: number;
        violations: number;
    };
    heldOut: {
        meanP: number;
        cost: number;
        violations: number;
    };
}>;
declare const ExperimentEntry: import("../schema.ts").Schema<{
    partitionMetrics: {
        heldIn: {
            meanP: number;
            cost: number;
            violations: number;
        };
        heldOut: {
            meanP: number;
            cost: number;
            violations: number;
        };
    };
    roundId: string;
    candidateId: string;
    diffDigest: string;
    auditRecord: {
        runId: string;
        driverId: string;
        origin: "local" | "remote" | "evaluation";
        phase: "completed" | "started" | "failed" | "cancelled" | "timeout";
        at: string;
        native: {
            engine: string;
            version: string;
            modelDigest?: string;
            device?: string;
        };
        usage?: {
            inputTokens: number;
            outputTokens: number;
            latencyMs: number;
        };
    };
    gateVersion: string;
    driverVersion: string;
    driverFingerprint: string;
    seeds: {
        heldIn: string;
        heldOut: string;
        sealed: string;
    };
    decision: "accept" | "reject" | "keep" | "rollback";
    reasonCodes: string[];
    transition?: {
        fromProfileDigest: string;
        toProfileDigest: string;
        toMarkDigest?: string;
    };
    sealedDecision?: {
        checkId: string;
        policyDigest: string;
        baselineCheckpointId: string;
        candidateCheckpointId: string;
        baselineReceiptDigest: string;
        candidateReceiptDigest: string;
        lateRegressions: number;
    };
}>;
declare const VerificationMarkBody: import("../schema.ts").Schema<{
    gateVersion: string;
    artifactDigest: string;
    suiteDigest: string;
    metricsDigest: string;
    ledgerSequence: number;
}>;
declare const PayloadSchema: import("../schema.ts").Schema<{
    kind: "candidate";
    entry: {
        partitionMetrics: {
            heldIn: {
                meanP: number;
                cost: number;
                violations: number;
            };
            heldOut: {
                meanP: number;
                cost: number;
                violations: number;
            };
        };
        roundId: string;
        candidateId: string;
        diffDigest: string;
        auditRecord: {
            runId: string;
            driverId: string;
            origin: "local" | "remote" | "evaluation";
            phase: "completed" | "started" | "failed" | "cancelled" | "timeout";
            at: string;
            native: {
                engine: string;
                version: string;
                modelDigest?: string;
                device?: string;
            };
            usage?: {
                inputTokens: number;
                outputTokens: number;
                latencyMs: number;
            };
        };
        gateVersion: string;
        driverVersion: string;
        driverFingerprint: string;
        seeds: {
            heldIn: string;
            heldOut: string;
            sealed: string;
        };
        decision: "accept" | "reject" | "keep" | "rollback";
        reasonCodes: string[];
        transition?: {
            fromProfileDigest: string;
            toProfileDigest: string;
            toMarkDigest?: string;
        };
        sealedDecision?: {
            checkId: string;
            policyDigest: string;
            baselineCheckpointId: string;
            candidateCheckpointId: string;
            baselineReceiptDigest: string;
            candidateReceiptDigest: string;
            lateRegressions: number;
        };
    };
} | {
    kind: "verification-mark";
    mark: {
        gateVersion: string;
        artifactDigest: string;
        suiteDigest: string;
        metricsDigest: string;
        ledgerSequence: number;
    };
}>;
declare const RecordSchema: import("../schema.ts").Schema<{
    at: string;
    version: 1;
    sequence: number;
    previous: string;
    digest: string;
    payload: {
        kind: "candidate";
        entry: {
            partitionMetrics: {
                heldIn: {
                    meanP: number;
                    cost: number;
                    violations: number;
                };
                heldOut: {
                    meanP: number;
                    cost: number;
                    violations: number;
                };
            };
            roundId: string;
            candidateId: string;
            diffDigest: string;
            auditRecord: {
                runId: string;
                driverId: string;
                origin: "local" | "remote" | "evaluation";
                phase: "completed" | "started" | "failed" | "cancelled" | "timeout";
                at: string;
                native: {
                    engine: string;
                    version: string;
                    modelDigest?: string;
                    device?: string;
                };
                usage?: {
                    inputTokens: number;
                    outputTokens: number;
                    latencyMs: number;
                };
            };
            gateVersion: string;
            driverVersion: string;
            driverFingerprint: string;
            seeds: {
                heldIn: string;
                heldOut: string;
                sealed: string;
            };
            decision: "accept" | "reject" | "keep" | "rollback";
            reasonCodes: string[];
            transition?: {
                fromProfileDigest: string;
                toProfileDigest: string;
                toMarkDigest?: string;
            };
            sealedDecision?: {
                checkId: string;
                policyDigest: string;
                baselineCheckpointId: string;
                candidateCheckpointId: string;
                baselineReceiptDigest: string;
                candidateReceiptDigest: string;
                lateRegressions: number;
            };
        };
    } | {
        kind: "verification-mark";
        mark: {
            gateVersion: string;
            artifactDigest: string;
            suiteDigest: string;
            metricsDigest: string;
            ledgerSequence: number;
        };
    };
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
export declare class ExperimentLedger implements LedgerStore {
    private readonly db;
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
    appendVerificationMarkPayload(mark: VerificationMarkBody): ExperimentRecord;
    /**
     * Append acceptance and its mark in one transaction, relative to the prepared ledger tip.
     * @param entry Host-authorized accepted evaluation.
     * @param input Mark fields before the candidate's sequence is assigned.
     * @param expectedTip Digest observed when the promotion was prepared; concurrent changes refuse the commit.
     * @returns The committed mark body; a failed transaction cannot publish only the acceptance.
     */
    appendAcceptanceWithMark(entry: ExperimentEntry, input: Omit<VerificationMarkBody, 'ledgerSequence'>, expectedTip: string): VerificationMarkBody;
    private appendPrepared;
    private append;
    /**
     * Validate and return retained records; gaps, altered content or unsupported schema fail closed.
     */
    read(): ExperimentRecord[];
    /** Export one verified snapshot beside the database through the trusted host capability only. */
    exportSnapshot(name: string): Promise<{
        records: number;
        sha256: string;
    }>;
    close(): void;
    private assertOpen;
}
export {};
