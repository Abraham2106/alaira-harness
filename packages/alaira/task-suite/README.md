---
description: "Load versioned task manifests and apply deterministic read-only verifiers to explicit artifacts."
kind: "package-library"
---

# Alaira task suite

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-alaira-task-suite` loads versioned task manifests and applies deterministic verifiers. Catalog loading and `evaluateTask` only inspect data. Optional `DockerEvaluationRunner` and `EvaluationRuns` execute scripts in isolated containers with durable CPU-run admission. `ModelTaskEvaluator` connects a borrowed model driver to those runs and the host audit ledger; none of these APIs automatically certifies a model baseline.

## Use this package

Import `loadTaskCatalog` and `evaluateTask` from `@deepseek-ai/dsh-alaira-task-suite`. Load a caller-selected directory, resolve an exact task revision with `catalog.get(id, version)` and evaluate an explicit artifact. This is a module API, with no service or profile layer to mount; see [the entry point](src/index.ts).

Definitions, catalog entries and result details are owned immutable snapshots. Hashes preserve every JSON key, including `__proto__`. Suite version `1.0.0` is supported; unknown fields in known schemas and other suite versions are errors. Unknown verifier kinds remain `unsupported`, with extension fields uninterpreted. Both catalog entry points reject empty input.

## Task format

A manifest fixes the suite identity, task id, immutable version, modality, explicit fixture input, verifier declaration, artifact limits within hard caps, optional metric and required capabilities. The catalog sorts tasks by identity and rejects duplicate `id@version` pairs. Unknown verifier kinds, unknown modalities or absent capabilities produce an `unsupported` declaration instead of a guessed evaluation.

```json
{
  "suite": "alaira-task-suite",
  "suiteVersion": "1.0.0",
  "id": "text-greeting",
  "version": "1.0.0",
  "title": "Return the canonical greeting",
  "modality": "text",
  "input": { "fixtures": { "prompt.txt": "Say hello.\n" } },
  "verifier": { "kind": "exact-text", "expected": "Hello, Alaira!", "normalize": "trim+crlf" },
  "requires": ["text"]
}
```

## Verifiers

### Text

`exact-text` compares the candidate text with a literal after `none`, `trim`, `crlf` or `trim+crlf` normalization. `json-subset` parses candidate JSON and asserts only the declared fields; arrays must match length and order. `text-checks` asserts required literals, forbidden literals and an optional line ceiling.

### Files

`file-set` compares a path-keyed candidate map with expected files declared either as exact text or as a SHA-256 digest. Extra files fail unless `allowExtra` is true.

### Git snapshot

`git-snapshot` inspects caller-captured `git status` and `git diff` text. It matches the complete status string and asserts `diff --git` path headers plus required lines. Git is never executed.

## Results and evidence

`evaluateTask` returns `pass`, `fail`, `error` or `unsupported`. A malformed artifact, an exceeded limit or a verifier observation error yields `error`; a missing capability yields `unsupported`. `metricValue` is `1` for pass, `0` for fail and `null` otherwise. The result always carries `evidenceKind: "synthetic"` and `baseline: false`.

## Isolated execution and durable runs

Native checks require explicit `ALAIRA_EVAL_DOCKER` and `ALAIRA_EVAL_IMAGE`; missing configuration skips them rather than reporting OS isolation success.

`DockerEvaluationRunner` requires a deployment-owned absolute Docker executable and a full local `sha256:` image ID. It uses only the local Linux daemon, never pulls images and sends scripts over stdin. Creation uses no host mounts, credentials, network or GPU, a read-only root, private PID/IPC namespaces, UID 65534, no capabilities or privilege escalation, 256 MiB memory, one CPU and 64 processes. Writable `/work` and `/tmp` are bounded tmpfs filesystems. Actual daemon configuration is checked before candidate input is sent; images with volumes are refused.

Scripts are limited to 64 KiB, combined output to 1 MiB and execution to at most 120 seconds. Cancellation/deadline terminates the CLI and force-removes the exact owned container, including descendants and anonymous volumes. Cleanup uses its own bounded grace; uncertain creation or removal returns `quarantined`. Missing daemon/image returns `unsupported` before creation. Host paths, Docker flags, environment and GPU options are not candidate inputs.

The repository fixture `fixtures/isolation.Dockerfile` builds a minimal shell image from an already-cached public source. It is not bundled or automatically built. Operators must review the source and retain its upstream licensing obligations before distributing derived binaries. Other interpreters or CLI agents need a separately prepared and pinned image.

`EvaluationRuns(path, maximum)` defaults to 10,000 retained records and rejects further admission at the bound. It uses its own versioned SQLite database, immediate transactions and epoch-checked transitions. Only one CPU-container run is acquiring/running at a time; quarantine blocks the queue. Pending user work gets a five-second aging advantage. `enqueue` stores a versioned task reference and script hash; `claim` acquires a new epoch; `execute` checks the persisted hash, prevents duplicate dispatch and records the container name before creation. Results retain only output hashes and native outcomes, never script/output content.

Opening storage never takes over another owner. `claim(expectedId)` only claims when that intent is next; `cancelQueued(id)` cancels only pending work and cannot release an active range. `quarantine` increments the epoch without declaring native resources free. Interrupted effects are not automatically replayed and there is no automatic quarantine release. The caller must retain candidate input for an explicit retry. These CPU-run epochs do not acquire or release GPU ownership.

Native process completion is separate from verifier success. Feed bounded output artifacts to `evaluateTask`; a zero exit code never creates a task pass or a model baseline. `IsolatedResult` reports exit, cleanup and cancellation/deadline/output-limit observations; `EvaluationRun` retains the durable epoch and content-free outcome.

## Host-mediated model evaluation

Construct `ModelTaskEvaluator(audit, runs, runner)` explicitly in trusted host code and call `evaluate(task, driver, request, authority)`. It supports text and file tasks, borrows the admitted `ModelDriver` and replaces request tool declarations. Text mode exposes one fixed `run_isolated` tool. Its exact model-visible description is: “Run a shell script in a disposable CPU container. No network, host files or GPU. Each call starts with an empty workspace.” Only an object containing one UTF-8 script of at most 64 KiB is accepted. Unknown tools and extra fields are denied; no session authority, shell tool or RPC is registered.

The host supplies actor, policy revision, revocation signal and a synchronous liveness check. Decisions commit before dispatch and authority is rechecked afterward. Model and tool outcomes share their respective operation identities. Audit write failure makes this evaluator instance unusable, including after writer recovery. Malformed/forbidden calls produce a denial, never host dispatch. Cancellation reaches the borrowed driver and container runner; a non-cooperative driver remains awaited, so the 120-second signal is not proof of native termination.

Each evaluation allows at most eight model requests, eight tool calls and 1 MiB of cumulative serialized request/chunk/tool-result traffic, including wrappers and multibyte text. Exactly one explicit terminal chunk is required per request. Scripts use the durable CPU queue; contention cancels only the new unclaimed intent and rejects without claiming another run. Uncertain cleanup remains quarantined. Every script tool call uses a fresh container: prior container files are unavailable to later calls. Results expose verifier output, driver declaration, step count and run IDs, without persisting prompt/script/output bodies. The verifier retains `synthetic`/`baseline:false`; native model identity, repeatability, aggregate quality and GPU ownership require separate evidence.

File mode exposes only `read_file` and `write_file`. Their fixed descriptions are “Read a task fixture or a file written during this evaluation.” and “Write a task output file by relative path.” Both operate on data in memory, never the host filesystem; file mode cannot run scripts. Reads resolve only explicit input fixtures or current outputs and return a tool error for missing paths. Writes validate normalized relative paths, exact argument keys and the task's UTF-8 byte/file-count limits before committing after the audit decision and authority check. Invalid writes preserve prior outputs. Fixtures remain unchanged. Verification uses only actual tool-written outputs, excluding untouched fixtures and final model claims; final text cannot fabricate a passing file result. File data is discarded after the evaluation. Git capture and native file-model baselines remain pending.

## Boundaries

Path normalization rejects absolute paths, drive letters, empty segments, `.`/`..` traversal and NUL bytes. This is data hygiene for fixture keys, not operating-system confinement. `evaluateTask` accepts an explicit artifact object; it does not read a workspace, resolve symlinks, spawn a process or enforce filesystem permissions.

## Known Limitations and Deferred Work

- Catalog verification does not authorize model, shell, Git or workspace access; isolated execution requires the explicit runner API.
- Native model baselines, GPU scheduling, automatic recovery, CLI adapters and result aggregation remain separate work. Docker isolation and the explicit model mediator do not enable arbitrary evaluation sessions or confine existing host tools.
- Path checks sanitize manifest keys and cannot prove that a future host executes candidates safely.
- Verifier semantics are intentionally small: no regex, patch application, binary files or rename detection.
- Host TypeScript references, source aliases and the workspace lockfile include this library. No runtime profile mounts it. The example `tasks/` directory is repository-only; callers supply their own catalog directory.
