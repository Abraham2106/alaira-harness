---
kind: upgrade-guide
description: "Sealed checkpoint runners require durable storage and return explicit token and execution receipts."
---

# Durable sealed checkpoint storage

English | [中文](guide.zh.md)

## Change

`SealedCheckpointRunnerOptions.statePath` is required. Checkpoints are one-use reservations in a host-owned SQLite database; restart, failure and crash no longer reset consumption. Catalog, registrations, split, repetitions and query cap are bound to that database. The runner returns structured metrics, token totals, execution counts and comparison identities instead of a flat aggregate. Missing usage no longer falls back to milliseconds.

The self-improving host supports a separate sealed execution mode. Ordinary `start()` does not query sealed data, and the sealed host cannot run the ordinary campaign. This does not preregister or complete a scientific study.

## Migration

1. Before querying, fix the catalog, sealed split, registrations, repetitions and `nSl`. Set an absolute, protected `statePath` in every runner construction and reuse it across restarts. There is no reliable historical counter to migrate from the former in-memory runner; do not declare old queries unconsumed.
2. Read `result.metrics`, `result.cost`, `result.executions` and `result.comparison`. Treat incomplete costs or executions as incomplete evidence. Call `close()` during owner cleanup. Failed evaluations retain measured costs in `SealedCheckpointEvaluationError`.
3. For Loader integration, launch a separate host with `executionMode: sealed` and `sealedEvaluation: { statePath, nSl, checkpoints }`. Every checkpoint contains `id`, `taskRefDigest` and the exact archived `profileDigest`. Call `runSealedCheckpoint(id)` instead of `start()`; do not pass its results to the optimizer.
4. Confirm a restarted or competing owner refuses an already consumed ID before model dispatch. Preserve interrupted reservations without rerunning them or fabricating results. Archive budget files with study evidence; deleting/copying them to reset consumption is unsupported. See the [runner reference](../../../../packages/alaira/task-suite/README.md).
