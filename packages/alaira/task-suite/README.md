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

Model campaigns additionally require `input.instructions`, an executor-visible task statement independent of the verifier. `ModelTaskEvaluator` appends it to the host's request messages; it never derives instructions from verifier assertions. `CampaignEvaluator` rejects a catalog missing those statements before model evaluation. Legacy examples below remain data-verifier fixtures; select new immutable task revisions for a model campaign. See the [migration guide](../../../docs/upgrade-guide/v0.2.1-rc.3/self-improving-profiles/guide.md).

Campaign quality uses all planned held-in/held-out tasks and repetitions as its denominator. Verifier errors and unsupported outcomes contribute zero rather than disappearing from the average. `CampaignKernelResult.executions` records the planned count, valid completed/within-limit results and error/unsupported results. Both partitions must be nonempty. Exceptions abort evaluation; a deadline signal alone does not establish native termination or produce a complete result.

`CampaignEvaluator.toProposerView` exposes only held-in metrics and failure traces, and checks each trace's task id/version against held-in membership. Held-out/sealed aggregates, partition hashes and seeds remain evaluator-side; a trace from another partition is rejected before it can guide a candidate.

Verifier replies remain pending until their child exits successfully and closes. Nonzero exit, timeout, cancellation or malformed IPC yields an error only after native close; termination escalates when needed. Built evaluation uses the shipped `lib/verifier-child.js` sidecar under plain Node. Source tests use the declared TSX ESM launcher. The parent rechecks authority after verification before returning a measured task result.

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

Campaign results carry `comparison`: digests of the catalog/split/repetitions and fixed generation settings, the model route and driver identity, a visible `nativeModelIdentity`, and evaluator runtime bytes plus selected Docker/Git configuration. Local GGUF bytes and Ollama manifests are pinned by SHA-256, including a composite manifest digest for sharded GGUFs; LM Studio is marked provider-reported, and drivers without native readback are marked requested-only. Campaign and sealed evaluations recheck native identity before and after every repetition and fail on drift. Source and compiled runtimes have distinct identities. Harness messages and profile-controlled output limits are excluded so candidate overlays can change. `areCampaignsComparable` checks these identities, driver metadata and all partition hashes; a different model, plan or evaluator cannot support R1.

The evaluator digest identifies this package and backend selection. Native model readback attests local artifact bytes or a provider-reported identity as declared above; requested-only identities do not attest remote weights. The evaluator digest still does not attest executable bytes or OS confinement; those need independent native evidence.

## Verifiers

The source verifier resolves its TSX ESM hook to an absolute module URL before forking. A caller's workspace may be outside the repository and need not contain `node_modules/tsx`. Built workers still run plain JavaScript without that hook.

`ModelEvaluationResult.cost` and `CampaignKernelResult.cost` use tokens only: total observed input/output tokens, model calls and a completeness flag. Partition `cost` remains a mean in that same unit; campaign budgets use the total instead. Missing usage never falls back to latency, and incomplete multi-step usage is not exposed as complete `usage`. `ModelEvaluationError` and `CampaignEvaluationError` retain measured costs and the original cause when execution fails. Campaign drift errors preserve `BACKEND_DRIFT`.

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

Construct `ModelTaskEvaluator(audit, runs, runner)` explicitly in trusted host code and call `evaluate(task, driver, request, authority, options?)`. It supports text and file tasks, borrows the admitted `ModelDriver` and replaces request tool declarations. Text mode exposes the fixed `run_isolated` tool. File mode exposes `read_file`/`write_file`. Host-supplied `options.userlandTools` may add snapshot-bound read-only tools and, on file tasks, workspace-write tools whose `{ writes:[{path,text}] }` payloads are applied through the existing session. Executable userland code is dispatched only through `UserlandIsolatedExecutor`; the application connects this to `DockerEvaluationRunner`, with no host child-process fallback. A missing runner/image, failed invocation, or unconfirmed cleanup fails closed. The disposable container has no network or host mounts, a read-only root and temporary `/work` and `/tmp`; Node permissions further restrict candidate code to reading `/work` and writing `/tmp`. These Node permissions are defense in depth, not the security boundary. Workspace-write tools return write intents that the evaluator applies only through its existing session. The code-level execution boundary still needs the paper's I1–I3 adversarial tests before claiming the paper's security requirements. Text tasks omit workspace-write tools. Paths outside the session are denied. The exact `run_isolated` description is: “Run a shell script in a disposable CPU container. No network, host files or GPU. Each call starts with an empty workspace.” Only an object containing one UTF-8 script of at most 64 KiB is accepted. Unknown tools and extra fields are denied; no session authority, shell tool or RPC is registered.

The host supplies actor, policy revision, revocation signal and a synchronous liveness check. Decisions commit before dispatch and authority is rechecked afterward. Model and tool outcomes share their respective operation identities. Audit write failure makes this evaluator instance unusable, including after writer recovery. Malformed/forbidden calls produce a denial, never host dispatch. Cancellation reaches the borrowed driver and container runner; a non-cooperative driver remains awaited, so the 120-second signal is not proof of native termination.

Each evaluation allows at most eight model requests, eight tool calls and 1 MiB of cumulative serialized request/chunk/tool-result traffic, including wrappers and multibyte text. Exactly one explicit terminal chunk is required per request. Scripts use the durable CPU queue; contention cancels only the new unclaimed intent and rejects without claiming another run. Uncertain cleanup remains quarantined. Every script tool call uses a fresh container: prior container files are unavailable to later calls. Results expose verifier output, driver declaration, step count and run IDs, without persisting prompt/script/output bodies. The verifier retains `synthetic`/`baseline:false`; native model identity, repeatability, aggregate quality and GPU ownership require separate evidence.

File mode exposes only `read_file` and `write_file`. Their fixed descriptions are “Read a task fixture or a file written during this evaluation.” and “Write a task output file by relative path.” Both operate on data in memory, never the host filesystem; file mode cannot run scripts. Reads resolve only explicit input fixtures or current outputs and return a tool error for missing paths. Writes validate normalized relative paths, exact argument keys and the task's UTF-8 byte/file-count limits before committing after the audit decision and authority check. Invalid writes preserve prior outputs. Fixtures remain unchanged. Verification uses only actual tool-written outputs, excluding untouched fixtures and final model claims; final text cannot fabricate a passing file result. The file workspace is not persisted; content sent to the borrowed driver remains subject to its context/cache policy. Native file-model baselines remain pending.

## Trusted Git capture

For `git-snapshot`, supply `new GitSnapshotter(absoluteGitExecutable)` as the fourth evaluator constructor argument. Missing backend/binary returns a verifier `unsupported` result before any model request; no Git installation or fallback occurs. The model receives the same data-only file tools. After its final response the host audits and captures status/diff in an owned temporary repository built from fixtures plus actual tool writes. Model-authored status/diff text is ignored. Status is captured before host-created index intent entries; the diff then includes new file bodies as well as tracked changes. Commands are fixed; no shell, hooks, templates, signing, remotes, inherited Git routing/configuration, external diff or textconv is used. Git is trusted host tooling, not an OS sandbox for candidate code or CLI agents.

Capture accepts only relative portable ASCII paths (letters, digits, dot, underscore, hyphen and slash). Git control/ignore/attribute files, DOS device names, case aliases, trailing dots and short-name/ADS escapes are rejected before materialization. Inputs, outputs and complete captures obey task byte/count limits; each command has a ten-second deadline and 1 MiB output bound. Cancellation reaches Git and cleanup is awaited. Unknown native/cleanup failures reject rather than fabricate a snapshot. Native checks require `ALAIRA_EVAL_GIT` explicitly.

Example task `git-snapshot@1.0.0` is an honest untracked add: fixtures have no `src/greeting.txt`, the public prompt names `Hello, Alaira!`, and the verifier expects porcelain `?? src/greeting.txt`. Revision `1.0.1` is a tracked modify of a seeded `Hello\n` file to the same greeting (` M`). A known-good capture must pass and a noop/wrong-status capture must fail; that is evaluator correctness, not a live Codex 6/6 or GPU baseline. Diff path checks require complete header lines, so an added content line cannot impersonate a changed path. See the [upgrade note](../../../docs/upgrade-guide/v0.2.1-rc.3/git-verifier-headers/guide.md).

## Boundaries

Path normalization rejects absolute paths, drive letters, empty segments, `.`/`..` traversal and NUL bytes. This is data hygiene for fixture keys, not operating-system confinement. `evaluateTask` accepts an explicit artifact object; it does not read a workspace, resolve symlinks, spawn a process or enforce filesystem permissions.

## Independent sealed checkpoints

`SealedCheckpointRunner` accepts an absolute `statePath`, a fixed split, positive repetitions, one-use checkpoint IDs bound to sealed task-reference digests, and a non-negative `nSl` query cap. One query runs the checkpoint's declared repetitions; the cap counts checkpoint invocations, not model steps or tokens. Its private SQLite database binds the catalog, sealed split, registrations, repetitions and cap. Changing that policy at the same path fails rather than resetting consumption.

The runner reserves each checkpoint in an immediate transaction before evaluation. A competing instance, restart, failure or crash cannot reuse that ID or refund it. Completed and failed queries retain content-free receipts; an interrupted reservation remains consumed without a fabricated result. `close()` releases this instance's connection, preserving the database. Host ACLs must protect the budget file; copying or deleting it is not a supported way to reset a study.

`runCheckpoint` returns `metrics`, total token `cost`, observed execution counts and plan/model/evaluator identities. Missing usage sets `cost.complete` to false; it never becomes latency. Error/unsupported executions remain in the planned score denominator and cannot claim completion. `SealedCheckpointEvaluationError` retains measured cost on failure. Receipts contain no task bodies, prompts or traces. The ordinary campaign/proposer projections do not accept sealed results. The [independent host operation](../self-improving/README.md) owns profile loading and process selection; this library alone does not enforce process separation or preregister a scientific study.

`readCheckpoint(id)` validates a completed stored receipt against its registration without another model call. It checks numeric outcomes by repetition, score/count consistency, token accounting and comparison identities, and returns a SHA-256 digest of the exact receipt's UTF-8 bytes. Failed, interrupted, aggregate-only historical or inconsistent receipts cannot authorize an automatic decision. Host-supplied `decisionPolicyDigests`, one per preregistered comparison pair, bind independent comparison rules into the budget policy before querying; a durable budget opened under another policy refuses to open. The [independent host](../self-improving/README.md) owns any subsequent rollback decision; ordinary gate/proposer projections still receive no sealed scores.

`readFailureReceipt(id)` validates a consumed failed query after restart and returns only its stable error code, token cost, comparison digests, partial outcomes/counts and interrupted repetition. It rejects extra fields and inconsistent aggregates. This is audit evidence, not a completed checkpoint result; the reservation remains consumed and the query cannot be retried.

## Known Limitations and Deferred Work

- Catalog verification does not authorize model, shell, Git or workspace access; isolated execution requires the explicit runner API.
- Native model baselines, GPU scheduling, automatic recovery, CLI adapters and result aggregation remain separate work. Docker isolation and the explicit model mediator do not enable arbitrary evaluation sessions or confine existing host tools.
- Path checks sanitize manifest keys and cannot prove that a future host executes candidates safely.
- Verifier semantics are intentionally small: no regex, patch application, binary files or rename detection.
- Host TypeScript references, source aliases and the workspace lockfile include this library. No runtime profile mounts it. The example `tasks/` directory is repository-only; callers supply their own catalog directory.
