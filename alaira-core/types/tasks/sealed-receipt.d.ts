import type { SealedCheckpointFailureReceipt, SealedCheckpointResult } from './sealed-runner.ts';
/**
 * Decode a completed checkpoint, deriving scores/counts again from its bounded observations.
 * @param text Stored host-authored receipt; failed, interrupted and historical aggregate-only receipts refuse automatic decisions.
 * @returns Validated numeric result and identities, without task or model text.
 */
export declare function parseSealedCheckpointReceipt(text: string): SealedCheckpointResult;
/** Decode content-free failure evidence for a consumed query without treating it as a decision result. */
export declare function parseSealedCheckpointFailureReceipt(text: string): SealedCheckpointFailureReceipt;
