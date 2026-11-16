---
kind: upgrade-guide
description: "Gamma-3 binds verification marks to archived profiles and resumes committed promotion intents."
---

# Profile-bound promotion recovery

English | [中文](guide.zh.md)

## Change

`gamma-3` verification marks use `artifactDigest` for the full archived profile. Candidate entries retain their patch `diffDigest`. The JSON/SQLite layout and historical records are unchanged; the gate version distinguishes the meaning. Old diff-only marks remain readable and are refused for automatic profile recovery.

The campaign records a promotion intent before ledger/pointer effects. Restart completes a matching committed promotion without more model calls or a second mark, preserving the previous-profile rollback target. Journal readers now verify digests and consecutive sequences. An intent alone cannot authorize activation.

## Migration

1. Preserve existing ledgers, journals, profile archives and pointers. Do not overwrite old marks or reinterpret `gamma-1`/`gamma-2` diff digests as profile identities. Re-evaluate and promote with the current gate to produce a new profile-bound mark.
2. Pass `ModelHarnessProfileStore` to `promoteAcceptedCandidate`; it is now required. Reconciliation's hint must match the profile sealed in the latest mark. A later rollback or corrupt archive refuses recovery.
3. Resume using the same campaign ID, suite, driver and gate policy. `start()` completes recovery before another evaluation. The current writer saves a complete prepared pair and can retry it before commit at the same ledger tip. A changed policy, unmatched or incomplete intent fails explicitly; preserve the state rather than deleting records to bypass the check.
4. Keep journal payload `digest` reserved for the writer. Altered payloads or sequence gaps are untrusted. Historical valid records need no rewrite. New `promotion_intent` steps require the updated reader; downgrading the writer/reader is not supported.
5. Use the [atomic promotion migration](../atomic-promotion/guide.md) for acceptance/mark transaction recovery, including a crash after the first insert. Rollback has its own [durable transition migration](../durable-rollback/guide.md). See the [gate reference](../../../../packages/alaira/gate/README.md).
