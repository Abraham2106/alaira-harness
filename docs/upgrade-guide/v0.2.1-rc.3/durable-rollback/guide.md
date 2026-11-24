---
kind: upgrade-guide
description: "Durable rollback adds profile transitions and preserves the previous verification mark."
---

# Durable profile rollback

English | [中文](guide.zh.md)

## Change

Rollback records the source and target digests before changing the active pointer. Pointer files may carry `revertMarkDigest`; rollback entries may carry `transition` and optional [sealed decision metadata](../sealed-regression-rollback/guide.md). Readers accept older records without rewriting their hashes, but old strict readers reject the new fields. SQLite table layout and Session histories are unchanged.

`rollbackAfterGateRegression` now requires the profile store. Recovery verifies the target archive and any saved mark, respects a newer promotion, and refuses legacy rollback entries without a target. Host-requested rollback does not certify a sealed checkpoint.

## Migration

1. Preserve the existing ledger, journal, profile archives and pointer files together. Upgrade all readers before creating new transitions; do not remove fields to force an older reader to accept them.
2. Pass `ModelHarnessProfileStore` as the fourth argument to `rollbackAfterGateRegression`. Use `reconcileRollbackWithLedger` before dependent inference; the self-improving host does so at startup.
3. Do not invent a target or mark for historical rollback rows. Missing or inconsistent recovery data requires host review and prevents automatic continuation.
4. Confirm recovery restores the recorded profile and its existing mark without adding model calls or duplicate ledger rows. The rolled-back campaign returns `rolled_back`. See the [gate reference](../../../../packages/alaira/gate/README.md).
