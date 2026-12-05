---
description: "Opt-in journaled harness campaigns with host-owned evaluation, admission and promotion."
kind: "package"
---

# Self-improving harness campaigns

English | [中文](README.zh.md)

## Host configuration

The Loader schema accepts `evaluationDocker` (absolute executable and immutable image ID), `evaluationGitExecutable` (absolute executable) and the host-fixed `gateAblation` flags. The service forwards its complete validated host config into campaign construction. The shipped Web bundle reads `ALAIRA_EVAL_DOCKER` and `ALAIRA_EVAL_IMAGE` for `evaluationDocker`; set both to configure the runner. A partial pair fails schema validation. This does not enable the self-improving service: its shipped row remains disabled with `enabled: false`. Omit optional `gitRoot`, `profilesDirectory` and `campaignId` to use their owner-resolved defaults; empty strings are not default sentinels. See the [Loader migration guide](../../../docs/upgrade-guide/v0.2.1-rc.3/self-improving-loader/guide.md).

On Linux, `strictLinuxGuards: true` opts into strict pre-step guard decisions and requires `evaluationDocker`. Guards must return exactly `{ kind: "allow" }` or `{ kind: "deny", reason: "…" }`; no decision, malformed or partial output, process failure, and unconfirmed cleanup all block evaluation. Leaving the flag off preserves the existing protocol.

The Cordis service is disabled by default. `start()` rejects while `enabled` is false. Local UI may GET `/api/alaira/self-improving/campaign/status` and POST `/api/alaira/self-improving/campaign/start` when the flag is on; both 404 when disabled. Sealed hosts and overlapping starts return 409. That start path is not a G4 protocol campaign. An enabled host supplies a driver registration, exact model identity, task catalog, fixed partition seed, repetitions, candidate count, limits and host-owned journal/ledger locations. The direct evaluator requires an absolute catalog path, `identityDriverId` equal to `driverId`, and a non-placeholder model id. Startup checks for either the direct evaluator plus audit/driver services or both host evaluation hooks before opening campaign storage. Driver availability is independent of capability conformance.

To opt in from the Web profile, add an overlay to `$DSH_HOME/cordis.patch.yml`. A patch replaces the row's full config, so include the journal and ledger paths along with the evaluator identity. Set `ALAIRA_MODEL_DRIVER_ID` to a registered local driver such as `alaira-qvac` or `alaira-llamacpp`, `ALAIRA_MODEL_ID` to its exact model id, and `ALAIRA_TASK_CATALOG` to an absolute catalog directory. Catalogs containing process tasks also need an absolute Docker executable and immutable image id.

```yaml
- id: alaira-audit
  disabled: false
  config:
    path: !!js "(process.env.DSH_HOME || process.cwd()) + '/alaira/audit.sqlite'"
    maxRecords: 100000
- id: alaira-self-improving
  disabled: false
  config:
    enabled: true
    maxRounds: 32
    tauPar: 3
    candidateCount: 4
    rho: 0.1
    journalPath: !!js "(process.env.DSH_HOME || process.cwd()) + '/alaira/self-improving-journal.sqlite'"
    ledgerPath: !!js "(process.env.DSH_HOME || process.cwd()) + '/alaira/experiment.sqlite'"
    driverId: !!js process.env.ALAIRA_MODEL_DRIVER_ID
    identityDriverId: !!js process.env.ALAIRA_MODEL_DRIVER_ID
    identityModelId: !!js process.env.ALAIRA_MODEL_ID
    catalogDirectory: !!js process.env.ALAIRA_TASK_CATALOG
    evaluationDocker: !!js "(process.env.ALAIRA_EVAL_DOCKER || process.env.ALAIRA_EVAL_IMAGE) ? { executable: process.env.ALAIRA_EVAL_DOCKER, image: process.env.ALAIRA_EVAL_IMAGE } : undefined"
- id: alaira-self-improving-lineage
  disabled: false
```

The host connects the configured model to `createDefaultModelProposerHook` using its provider/model identity. Held-in failure evidence reaches the proposer; a model call supplies patches rather than an implicit scripted fallback. Fixture patches remain an explicit proposer input. The [proposer reference](../proposer/README.md) owns its evidence and admission rules.

The host's campaign audit header records adapter initialization as `started`; unmeasured usage is absent. It does not declare a completed native run or fabricate zero-token usage. Execution outcomes and token observations come from the evaluators and journal.

## Independent sealed host

`executionMode` defaults to `campaign`. A dedicated Loader process configured with `executionMode: sealed` calls `runSealedCheckpoint(id)` instead of `start()`. Each mode rejects the other operation before dispatch. `sealedEvaluation` supplies an absolute `statePath`, the `nSl` query cap and registrations containing `id`, `taskRefDigest` and an exact archived `profileDigest`. The host verifies that profile's model identity, materializes an isolated snapshot and supplies its actual prompt overlays to the [sealed runner](../task-suite/README.md). It does not activate that profile or append ordinary campaign/ledger records. Setup failures close acquired storage handles.

Checkpoint results return only to the independent caller; the ordinary loop never invokes this operation or receives its metrics. Durable reservation prevents replay after success, failure or a native crash. This mode separation is an application check; deployment must launch the independent process and protect its storage. Configuring a checkpoint after seeing results does not constitute scientific preregistration. See [storage migration](../../../docs/upgrade-guide/v0.2.1-rc.3/sealed-checkpoint-storage/guide.md).

Before querying, optional `sealedEvaluation.regressionChecks` fixes pairs containing `id`, `baselineCheckpointId` and `candidateCheckpointId`; that policy becomes part of the budget identity. In the independent host, `applySealedRegression(id)` reads the two completed receipts without another model call. Both must cover the same task, repetitions, plan/model/evaluator identities and pinned driver, have complete token usage and bounded executions, and report zero hard violations. Their profiles must match the active candidate and its previous verified mark; the candidate must match its accepted evaluation's suite and driver.

The fixed `paired-mean-v1` rule rolls back when candidate mean quality is strictly lower; it also counts aligned pass-to-fail observations. Equal or higher mean quality keeps the candidate. This is a deterministic operational rule, not a statistical generalization guarantee. Rollback records receipt/policy digests and sealed consumption before restoring the prior mark. Repeating the same check finishes an interrupted transition without duplicating the ledger or querying again. A newer promotion or changed evidence refuses replay. Unmarked bootstrap profiles and aggregate-only historical receipts cannot authorize this path. The local lineage panel keeps `dsl-checkpoint-regression` and `sealed-partition-consumed` as reason codes; sanitization rejects leaked payload keys and values and does not treat those recorded codes as a sealed leak. When the flag is on, `GET /api/alaira/self-improving/lineage/export` downloads sanitized JSONL (decisions, digests, marks) and omits partition metrics, seeds, audit envelopes, credentials and sealed comparison payloads; a disabled host answers 404. See [decision migration](../../../docs/upgrade-guide/v0.2.1-rc.3/sealed-regression-rollback/guide.md).

## Campaign execution

Before promotion, the host journals the complete prepared acceptance and mark, expected ledger tip, target profile, gate policy and round summary. On restart, it commits that pair if the tip is unchanged, or finishes an already committed `gamma-3` promotion. Neither path repeats model work or emits a duplicate mark. An already active marked pointer preserves its rollback target. Recovery rejects a changed gate policy, suite or driver, an incomplete intent or an unrelated ledger change. Journal reads verify digests and sequence continuity before trusting intents or costs.

The acceptance and mark share one SQLite transaction. A crash after the first insert leaves neither record; restart commits the validated preparation. Pointer writes remain a separate recoverable effect. Startup reconciles a durable rollback before promotion recovery or inference. A rollback for the current campaign returns `rolled_back`; repeated starts add no model calls or duplicate stop records. These recovery paths do not establish global inter-process serialization or power-loss guarantees. See [durable rollback](../../../docs/upgrade-guide/v0.2.1-rc.3/durable-rollback/guide.md). See the [atomic promotion guide](../../../docs/upgrade-guide/v0.2.1-rc.3/atomic-promotion/guide.md).

Costs use input plus output tokens exclusively. The budget counts all baseline, candidate, merge and proposer model calls, including rejected proposals. Omit `costBudget` for no configured token ceiling; an explicit zero stops before evaluation. R3 separately compares candidate executor totals with the baseline.

The journal records a cost start before each operation and its measured result afterward. Missing usage stops with `cost_unavailable`; observed work is a lower bound, never a free call. Resume restores settled spending and refuses further model work after an unsettled operation or unknown cost. Evaluation errors preserve their cause and measured cost. A settled call can exceed the remaining budget; the host then stops before further evaluation or promotion. This is not a prepaid or per-token provider cutoff.

R1 compares the baseline and candidate's observed plan, model and evaluator digests, driver metadata and partition hashes. These identities are retained in evaluation journal entries, including merge revalidation. A candidate that improves its scores under a different identity is rejected.

The loop evaluates a baseline, proposes candidates, preflights their tools, evaluates changes and applies the R1–R5 gate. It records decisions in the ledger and campaign steps in the journal. Accepted candidates can be merged and revalidated before a profile transition. A verification mark and active pointer identify promoted revisions.

The host loads each baseline or candidate from an isolated archived revision. Prompt and skill overlays become system text beside the task instructions. Declared tools run their self-tests and are not added to the model tool list. `agent/pre-step` guards run before the model; other guard hooks are refused. Userland verifiers may support or dispute using only the profile digest and surface names, never held-out or sealed payloads. Each candidate starts from the evaluated baseline, and a changed active pointer invalidates that comparison. Evaluation records carry the effective profile digest; promotion rejects a different materialized digest. Bootstrap preserves existing authoring files and reuses an active archived profile after restart. See [profile storage](../userland/README.md).

R5 uses each evaluation result's observed execution counts, including merged candidates. A baseline with missing, errored or unsupported executions returns `baseline_incomplete` without proposing or issuing a mark. Candidate incompleteness rejects promotion. The journal retains these counts with the profile digest; fixture seams must supply explicit observed results instead of completion defaults.

Admitted **read-only** and **workspace-write** userland tools with a snapshot `handler` are added after preflight. The host invokes the handler in a child process on the candidate snapshot (JSON in, JSON out). Workspace-write payloads `{ writes:[{path,text}] }` are applied only through the existing isolated file session; text tasks omit them. They are not extra Docker and not the authoring tree. `process`, `network` and `admin` tools stay off the model list. Kernel `run_isolated` / `read_file` / `write_file` remain reserved. A journaled round or passing fixture tests do not certify a real-model improvement, OS confinement or scientific validation. Full claims require observed gate inputs, baseline/candidate evidence, sealed checkpoints and demonstrated crash recovery and rollback.

The [real Loader regression](../../../apps/cli/tests/alaira-self-improving.spec.ts) boots a test-only app config in a separate process, with only the model substituted. It checks requests, SQLite decisions, costs and archived candidate bytes from outside the child. The normal gate rejects a more costly candidate; configured C4 permits it. A separate host-start fixture accepts a quality overlay whose observed cost stays within R3 and rejects cost and quality regressions **without** `gateAblation.C4`. Source mode uses TSX ESM; `DSH_EXAMPLE_MODE=lib` tests public compiled packages under plain Node. This proves the service/Loader path, not the complete shipped Web UI or a scientific campaign.
