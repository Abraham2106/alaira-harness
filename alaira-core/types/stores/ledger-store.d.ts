/**
 * Append-only experiment ledger, as the gate, the loop and lineage readers need it (ADR-D5).
 * The SQLite implementation is `ExperimentLedger` in `ledger/ledger.ts`.
 */
import type { ExperimentEntry, ExperimentRecord, VerificationMarkBody } from '../ledger/ledger.ts';
export interface LedgerStore {
    /** Append a candidate decision; with `expectedTip`, fail unless the ledger tip still has that digest. */
    appendCandidate(entry: ExperimentEntry, expectedTip?: string): ExperimentRecord;
    /** Append a verification mark whose credential was checked by the caller. */
    appendVerificationMarkPayload(mark: VerificationMarkBody): ExperimentRecord;
    /** Atomically append an accepted entry and its mark at `expectedTip`; returns the stored mark body. */
    appendAcceptanceWithMark(entry: ExperimentEntry, mark: Omit<VerificationMarkBody, 'ledgerSequence'>, expectedTip: string): VerificationMarkBody;
    /** Every record in sequence order, hash chain verified. */
    read(): ExperimentRecord[];
}
