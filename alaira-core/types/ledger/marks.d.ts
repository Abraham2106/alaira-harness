import { type LedgerStore } from '../stores/ledger-store.ts';
import { type Infer } from '../schema.ts';
import { type ExperimentEntry, type VerificationMarkBody } from './ledger.ts';
declare const HostMarkCredentialBrand: unique symbol;
/** Host-injected kernel capability; models and tools must never synthesize this object. */
export interface HostMarkCredential {
    readonly actor: string;
    readonly [HostMarkCredentialBrand]: true;
}
/** Issued only from host bootstrap code that already authenticated the kernel actor. */
export declare function createHostMarkCredential(actor: string): HostMarkCredential;
export interface VerificationMark {
    readonly version: 1;
    readonly at: string;
    readonly actor: string;
    readonly digest: string;
    readonly body: VerificationMarkBody;
}
declare const markInputSchema: import("../schema.ts").Schema<{
    gateVersion: string;
    artifactDigest: string;
    suiteDigest: string;
    metricsDigest: string;
}>;
export type VerificationMarkInput = Infer<typeof markInputSchema>;
/** Validate mark fields recovered from an owner-controlled durable intent. */
export declare function parseVerificationMarkInput(value: unknown): VerificationMarkInput;
/** Host-only atomic acceptance and mark issuance; rejected credentials cannot append either record. */
export declare function issueAcceptedCandidateMark(credential: HostMarkCredential, ledger: LedgerStore, entry: ExperimentEntry, input: VerificationMarkInput, expectedTip: string): VerificationMark;
/** Return the exact committed tip so publication need not scan the ledger again on the normal path. */
export declare function commitAcceptedCandidateMark(credential: HostMarkCredential, ledger: LedgerStore, entry: ExperimentEntry, input: VerificationMarkInput, expectedTip: string): {
    readonly mark: VerificationMark;
    readonly tip: string;
};
/**
 * Emit and persist a verification mark using host kernel credential only.
 * @param credential Injected host actor capability; never constructed from model output.
 * @param ledger Open experiment ledger whose tip must match the requested sequence.
 */
export declare function issueVerificationMark(credential: HostMarkCredential, ledger: LedgerStore, input: VerificationMarkInput): VerificationMark;
export {};
