---
kind: upgrade-guide
description: "Self-improving campaigns require archived profile bytes and explicit executor task instructions."
---

# Self-improving profile and task inputs

English | [中文](guide.zh.md)

## Change

Registered harness revisions now execute from archived bytes rather than mutable authoring files. Existing revision metadata and pointer JSON remain readable, but a revision without its archived artifacts cannot be activated. Authoring edits no longer modify an active revision implicitly.

Model campaigns require `input.instructions` in each task manifest. The executor receives that task statement separately from verifier assertions. Legacy manifests remain valid for data-only artifact verification; they cannot silently become model tasks by deriving a request from a verifier.

## Migration

1. Preserve the profile store and authoring sources. For a historical revision, read metadata with `ModelHarnessProfileStore.get(digest)`, then call `register(profile, sourceRoot)` with the original artifact files. Registration checks every digest and archives those exact bytes. It never invents missing historical content; recover unavailable files from a backup before activating that revision.
2. Activate the intended archived revision explicitly. Verify it with `resolveByDigest` and reopen the active pointer. Use `withSnapshot` to load runtime overlays; changing authoring files is not activation.
3. Create new immutable task revisions with an executor-visible `input.instructions` statement. Keep prior revisions unchanged and select a campaign catalog containing the new revisions through `catalogDirectory`. Do not copy hidden verifier logic into task instructions.
4. Re-preregister baselines for the new task/profile identities. Confirm that candidate evaluation leaves authoring files unchanged and that reopening or reverting a profile loads its original archived bytes. See the [profile reference](../../../../packages/alaira/userland/README.md) and [task reference](../../../../packages/alaira/task-suite/README.md).
5. Custom evaluators must return `CampaignKernelResult.executions` from observed results and `comparison` with actual plan/model/evaluator digests. Remove static `requiredExecutions` hook fields. Incomplete baselines stop before proposal; declaring the intended number complete is no longer sufficient. R1 rejects changed identities even when candidate scores improve. Existing receipts without these identities cannot establish comparability.
6. Supply measured `cost` on evaluation results and proposer adapters: `unit: 'tokens'`, total, model-call count and completeness. Never substitute milliseconds or omit failed proposal calls. R3 uses executor totals; the cumulative budget includes the proposer. Missing usage or an unsettled operation stops further consumption. Preserve journal cost records when resuming; historical journals without accounting require reconciliation and a new campaign identity. Omit `costBudget` for no ceiling; zero now prevents all model work. Evaluation failures carry cost and their original cause; drift retains its code.

New decisions use `gamma-2`. Preserve historical marks; do not reinterpret `gamma-1` as proof of token-total cost enforcement.
