---
description: "Fixed harness acceptance rules, host verification marks and reversible profile promotion."
kind: "package-library"
---

# Harness acceptance gate

English | [中文](README.zh.md)

## Acceptance inputs

`evaluateGate` accepts only non-regressive held-in/held-out quality with a strict gain on at least one partition (R1), zero hard violations (R2), cost within the configured ceiling (R3), admitted edits with passing tool tests (R4), and complete bounded executions (R5). Preregistered ablations can omit R2/R3; they do not disable execution or edit restrictions.

`areRequiredExecutionsComplete` checks R5 from the evaluator's planned count and observed outcomes. Ordinary task failures are valid completed executions. Errors, unsupported tasks or missing observations cannot satisfy R5. The campaign must supply these observations; a declared count does not attest that work happened. An incomplete baseline stops before proposal; an incomplete candidate is rejected.

R3 compares complete token totals over all required held-in/held-out executions, rather than adding partition means. Missing usage, negative/non-finite totals or unsafe integers reject R3. Proposer expenditure belongs to the campaign's cumulative budget, separately from the candidate executor's R3 comparison. An ablation omitting R3 does not remove campaign budget enforcement.

New decisions and marks use `gamma-3`. Its mark `artifactDigest` identifies the complete archived profile; the candidate entry retains the patch `diffDigest`. Historical `gamma-1`/`gamma-2` marks remain readable, but their artifact digest denotes a diff and cannot authorize automatic profile recovery.

## Promotion authority

Promotion requires a host mark credential and a verified profile revision. The host binds the revision it promotes to the digest actually evaluated. Durable pointer/ledger reconciliation and rollback APIs operate on those revisions. These checks do not replace independent task verifiers, immutable evaluation data, backend identity checks or OS confinement.

`promoteAcceptedCandidate` requires the profile store and verifies the archived target before recording acceptance. `latestVerifiedPromotion` checks the latest mark's gate version, accepted entry and metrics digest; a later rollback prevents recovery of an older promotion. `reconcilePointerWithLedger` verifies the archive even for an already active pointer and treats its profile hint only as an expected identity, never as authority to select another profile. See the [migration guide](../../../docs/upgrade-guide/v0.2.1-rc.3/profile-bound-promotion/guide.md).

`prepareAcceptedCandidate` captures the accepted entry, verification fields and exact ledger tip. `commitPreparedPromotion` verifies the archive and commits acceptance plus mark through the [ledger's atomic pair](../experiment-ledger/README.md); pointer activation follows. Durable intents are decoded with `parsePreparedPromotion`. A changed tip refuses the write rather than silently rebasing the decision. See the [atomic promotion guide](../../../docs/upgrade-guide/v0.2.1-rc.3/atomic-promotion/guide.md).

`rollbackAfterGateRegression` requires the profile store. It verifies the prior archive and any saved `gamma-3` mark, then appends a rollback entry containing the source and target profile/mark at the expected ledger tip before restoring the pointer. A rejected append leaves the pointer unchanged. `reconcileRollbackWithLedger` finishes an interrupted restoration idempotently, ignores transitions for other model identities and respects a newer promotion. Missing legacy transition data or an unexpected active profile refuses recovery. Sealed-regression labels require the caller to report sealed consumption; a host-requested rollback does not establish independent sealed validation. See [durable rollback migration](../../../docs/upgrade-guide/v0.2.1-rc.3/durable-rollback/guide.md).

`expectedTransition` binds a rollback request to its observed source and marked target; a different activation refuses the write. The pointer is checked again after archive preparation. `assertRollbackTargetMark` validates a saved mark against its immediately preceding acceptance. These checks do not certify global inter-process serialization. The [independent sealed host](../self-improving/README.md) uses stored observations and records `sealedDecision`; a manually supplied consumption boolean alone does not establish that evidence.
