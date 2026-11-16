---
kind: upgrade-guide
description: "Sealed rollback decisions require registered paired receipts and add optional decision metadata to ledger entries."
---

# Sealed regression rollback

English | [中文](guide.zh.md)

## Change

The independent host supports `applySealedRegression(id)`, which reads completed checkpoint receipts instead of accepting caller-declared scores or consumption booleans. `paired-mean-v1` rolls back a strictly lower candidate mean to the previous valid mark. It records the policy, two receipt digests and late-regression count in optional ledger `sealedDecision` metadata before restoring the pointer.

Checkpoint receipts include numeric per-repetition outcomes and driver identities. Historical aggregate-only receipts cannot authorize this operation. Existing records are not rewritten. Older strict ledger readers reject the added metadata; SQLite table layout and Session histories are unchanged.

## Migration

1. Upgrade ledger and checkpoint readers together. Preserve existing ledgers, budgets, journals, archives and pointer files; do not remove metadata to force an older reader to accept them.
2. Before querying, configure `sealedEvaluation.regressionChecks` with `id`, `baselineCheckpointId` and `candidateCheckpointId`. Both registered checkpoints must refer to the same sealed task and distinct archived profiles. This decision policy is bound to the existing budget identity; adding or changing it after queries refuses reopening that budget. Do not erase consumed queries to bypass the refusal.
3. Query both checkpoints from independent sealed processes. Complete token observations, execution counts and matching plan/model/evaluator identities are required. The current candidate and previous target must have valid marks matching the accepted suite and driver.
4. Call `applySealedRegression(id)` in the independent host. No model calls occur during the decision. A rollback stores receipt evidence and consumption, then restores the exact prior mark; repeating the same check finishes an interrupted write without another ledger row. Newer promotions or changed evidence refuse replay.
5. Preserve historical aggregate-only receipts for manual review. Do not fabricate outcomes or rerun consumed IDs to populate them. This operational rule is not scientific preregistration or a statistical guarantee. See the [host reference](../../../../packages/alaira/self-improving/README.md).
