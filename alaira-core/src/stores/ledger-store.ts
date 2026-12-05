/**
 * Append-only experiment ledger, as the gate, the loop and lineage readers need it (ADR-D5).
 * The SQLite implementation is `ExperimentLedger` in `ledger/ledger.ts`.
 */
import type { ExperimentEntry, ExperimentRecord, VerificationMarkBody } from '../ledger/ledger.ts'

export interface LedgerStore {
  /** Append a candidate decision; with `expectedTip`, fail unless the ledger tip still has that digest. */
  appendCandidate(entry: ExperimentEntry, expectedTip?: string): ExperimentRecord
  /** Append a verification mark whose credential was checked by the caller. */
  appendVerificationMarkPayload(mark: VerificationMarkBody, expectedTip?: string): ExperimentRecord
  /** Atomically append an accepted entry and its mark at `expectedTip`; returns the mark and its committed record digest. */
  appendAcceptanceWithMark(
    entry: ExperimentEntry, mark: Omit<VerificationMarkBody, 'ledgerSequence'>, expectedTip: string,
  ): { readonly body: VerificationMarkBody; readonly tip: string }
  /**
   * Hold the writer reservation for a synchronous publication conditional on a verified ledger snapshot.
   * Release in the same turn, without awaiting or invoking another ledger mutation.
   */
  holdCurrentTip(expectedTip: string): Disposable
  /** Optional exact verified tip observation; caller still needs a publication fence. */
  readTip?(): Readonly<Pick<ExperimentRecord, 'sequence' | 'digest'>>
  /** Every record in sequence order, hash chain verified. */
  read(): ExperimentRecord[]
}

/** Portable hosts may still use their full verified snapshot. */
export function observeLedgerTip(ledger: LedgerStore): Readonly<Pick<ExperimentRecord, 'sequence' | 'digest'>> {
  if (ledger.readTip) return ledger.readTip()
  const tail = ledger.read().at(-1)
  return { sequence: tail?.sequence ?? 0, digest: tail?.digest ?? '0'.repeat(64) }
}
