---
description: "Immutable per-model harness revisions, isolated materialization and reversible active pointers."
kind: "package-library"
---

# Model harness revisions

English | [中文](README.zh.md)

## Artifact ownership

`ModelHarnessProfileStore.register` reads the declared artifacts from its authoring workspace, verifies containment and SHA-256, and archives their bytes under `artifacts/<digest>` before publishing the revision and model identity index. An explicit second argument selects an isolated candidate source instead. Subsequent authoring edits do not change registered revisions. Duplicate or case-aliased paths are rejected.

`resolve` and `resolveByDigest` verify archived bytes. Missing or altered archives fail closed, including when a matching authoring file remains available. `get` reads revision metadata without resolving artifacts; it rejects metadata stored under another digest. Historical stores containing only references require the [migration steps](../../../docs/upgrade-guide/v0.2.1-rc.3/self-improving-profiles/guide.md).

## Runtime snapshots and rollback

`withSnapshot` creates a unique directory beneath an absolute host-owned parent, verifies and materializes one exact revision, and lends it to an asynchronous operation. It awaits cleanup after success or failure. Candidate writes remain confined to that copy and cannot alter another snapshot or its archived base.

`ActiveHarnessPointer` activates or reverts a verified archived revision. Reopening the pointer checks that its artifacts remain available. Rollback changes the runtime revision; it preserves the user's separate authoring files. Isolated evaluation uses `openIsolatedEvaluationOverlays` on the snapshot: prompts and skills become system text, tools are preflighted, and read-only plus workspace-write snapshot handlers become model-callable (writes returned as intents bind to the evaluation file session, not the host tree). Tool preflights and handlers, `agent/pre-step` guards, and verifiers are dispatched only through a host-provided `UserlandIsolatedExecutor`; missing profiles, runners, failed execution, or unconfirmed cleanup fail closed, with no host child-process fallback. The application executor records hash-only run receipts and uses `DockerEvaluationRunner` with an immutable local image ID. Each invocation runs in a disposable Linux container with networking disabled, a read-only root filesystem, a non-root user, dropped capabilities, resource limits, and fresh `/work` and `/tmp` tmpfs mounts; it materializes only digest-verified profile files under `/work`. Node's Permission Model further limits file access to `/work` and `/tmp`, but Docker provides the primary operating-system boundary. The runtime image must support `--permission` and `--experimental-strip-types` (verified here with Node 24.22.1); without a configured, Node-capable image, executable userland fails closed. `process`, `network` and `admin` tools are rejected before their self-tests run. `loadUserlandOverlays` still registers prompt and skill rows. Registering a profile does not attest to a model improvement.

`ActiveHarnessPointer` preserves the previous profile and its optional verification mark when switching revisions. Repeating activation of the same profile preserves that undo target. `restore` verifies the archived target and writes its exact profile/mark pair without another undo target; repeated restoration is idempotent. Ledger-authorized recovery belongs to the [gate](../gate/README.md). See [durable rollback migration](../../../docs/upgrade-guide/v0.2.1-rc.3/durable-rollback/guide.md) for pointer-reader compatibility.
