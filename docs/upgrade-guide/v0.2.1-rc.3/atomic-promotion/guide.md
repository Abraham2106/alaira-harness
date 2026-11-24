---
kind: upgrade-guide
description: "Promotion commits acceptance and verification together, with complete durable preparations for retry."
---

# Atomic promotion records

English | [中文](guide.zh.md)

## Change

Gate promotions commit candidate acceptance and its `gamma-3` verification mark in one SQLite transaction. Failure during either insert cannot publish only acceptance. The record layouts and historical hash chains are unchanged.

The journal now stores a complete `PreparedPromotion`: accepted metadata, verification fields and the expected ledger tip, without credentials or task bodies. Recovery either commits that exact pair at the unchanged tip or reconciles an already committed pair. It does not repeat inference.

## Migration

1. Keep using `promoteAcceptedCandidate` for a direct host promotion. Durable orchestrators use `prepareAcceptedCandidate`, retain the preparation in their verified journal, and call `commitPreparedPromotion`. The standard self-improving host does this automatically.
2. Use `issueAcceptedCandidateMark` for the host-authorized atomic ledger pair. Separate `appendCandidate` and `issueVerificationMark` calls remain available for existing purposes but must not implement a promotion transaction.
3. Resume with the same campaign, suite, driver and gate policy. A changed ledger tip refuses a fresh commit; never silently replace the saved expected tip. Retrying an already committed pair must not append it again.
4. Preserve historical partial records and older incomplete intents. They lack the complete preparation required for automatic retry and fail explicitly. Do not invent missing metrics, truncate the ledger or issue a mark from a profile hint. Reconcile them through the trusted host before starting a newly registered campaign.
5. Pointer activation follows the ledger transaction and remains recoverable. Rollback uses a separate [durable transition](../durable-rollback/guide.md). See the [ledger reference](../../../../packages/alaira/experiment-ledger/README.md).
