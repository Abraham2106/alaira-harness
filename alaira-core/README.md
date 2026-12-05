# @alaira/core

Alaira's self-improvement core: the logic that decides whether a harness change is kept. It has no dependency on DeepSeek Harness or on any npm package; it uses only Node.js built-ins (Node 24 or later). See the [upstream guide](../docs/project/UPSTREAM.md#alaira-core) for how Harness consumes it.

## Modules

| Module | Responsibility |
|---|---|
| `src/protocol` | Preregistered conditions, execution plans, campaign metrics and paired statistics (McNemar, bootstrap, Holm) |
| `src/ledger` | Append-only SQLite experiment ledger and host-only verification marks |
| `src/gate` | Acceptance rule R1–R5, promotion, rollback and pointer reconciliation |
| `src/userland` | Editable surfaces: profile store, active pointer, overlays, tool preflight, guards and verifiers |
| `src/profile` | Surface manifests, diff admission and kernel integrity verification |
| `src/tasks` | Task catalog, manifests, partitions, verifiers, isolated runs, campaign evaluation, sealed checkpoints and the host ports in `ports.ts`; task data lives in `tasks/`, `catalogs/` and `fixtures/` |
| `src/proposer` | Failure mining, candidate worktrees and the `ProposerSession` contract a host proposer implements |
| `src/loop` | The campaign loop (Algorithm 1), journal, merge, sealed regression and lineage projections |
| `src/hosts/dsh-sdk` | Host and Docker SDK transports plus experimental task evaluators; each task uses a disposable runtime and the core imports no DeepSeek Harness code |
| `src/schema.ts` | Strict runtime validation with type inference, in place of an external schema library |

Deployment-specific data, such as the integrity pins of a particular DeepSeek Harness checkout, stays in the connector, not here.

The SDK evaluator is experimental. A temporary home and working directory do not confine the runtime or its tools; it must not run untrusted candidates or claim container isolation. It rejects generation settings that it cannot enforce, including seeds, so it cannot yet run the preregistered campaign. It marks token usage complete only when the no-delegation overlay (`hosts-patches/evaluation-no-delegation.cordis.patch.yml`) is applied and every model call reports usage. Its current fingerprint identifies paths, not the bytes of the runtime or patches; it is insufficient for scientific comparison.

`DockerDshSdkRuntime` instead launches the SDK inside a verified, network-disabled Docker session with a pinned image, read-only root and no host mounts. `DockerDshSdkTextEvaluator` uses that transport for text tasks and verifies the response after confirming container removal. Its host must durably record each container name in the required `reserve` callback before creation; the evaluator does not provide crash recovery or storage itself. The SDK entry and patches must resolve to regular files under `/opt/alaira/` in the trusted image. It does not yet admit candidate patches, run file or Git tasks, connect a real model, attest the Docker engine, enforce generation seeds, or measure delegated costs. Its observed token cost is always marked incomplete; it is not ready for the preregistered campaign.

The Docker text evaluator can read a content-free R2 receipt when its trusted caller supplies an `auditDeployment` whose immutable image ID, SDK entry and ordered image patches match the evaluation options. This is a deployment pin, not an attestation of the Docker engine or of the image author's policy. Reading R2 does not make R3 cost complete or enable promotion.

## R2 audit coverage in launcher campaigns

The built-in DSH SDK and direct OpenRouter paths in `alaira run` lack a trusted audit source for evaluator-policy decisions. Each records `gate.r2AuditCoverage: "unavailable"` in the run manifest and rejects promotion with `R2` and `r2-audit-unavailable` even if every observed counter is zero. SDK notifications, provider completion metadata, and candidate patches cannot supply that coverage. Standalone `alaira eval` remains available for measuring task scores and token use; it does not promote profiles. This guard does not itself instrument SDK policy or certify isolation.

For an explicitly pinned, audited SDK deployment, policy coverage belongs to the still-owned completed turn. If the session owner is disposed while reading its audit, no coverage is returned. A successful protocol shutdown acknowledgment is necessary but not sufficient: a detected failure flushing the output or disposing the root makes the audited SDK exit nonzero. These checks do not attest cleanup errors that the underlying plugin infrastructure does not expose.

Embedding code can provide an explicitly audited DSH evaluator through `CampaignRunSeams.auditedDshEvaluator`. This is not a CLI setting. The embedding host must own and verify the runtime, policy, overlays, and isolation: a process claiming to support `session/audit` is not trusted by default. The scoped mode requires an audit receipt for every held-in and held-out execution. A missing or incomplete receipt fails R2, and any recorded violation fails R2 even when the audit is complete. The manifest records `gate.r2AuditCoverage: "required"` and the candidate journal records whether coverage was complete.

## Experimental policy descriptions

`describeConditionGate({ conditionId: "C1" })` describes the configured promotion policy. Adapted C1 applies R1, R4 and R5 and has no sealed checkpoints. It is not a literal reproduction of Self-Harness. C4 shares the effective rules but retains sealed checkpoints, while C0 and C7 have no loop gate. C6 descriptions require an explicit lineage scope.

This read-only API does not enable a condition in the launcher, change any gate rule, or provide evidence of execution, runtime confinement, or R2 audit coverage.

## Checks

```sh
node scripts/check-imports.mjs
node --experimental-transform-types --no-warnings --test "test/**/*.test.ts"
```

`check-imports` fails if any source or test imports anything other than `node:` built-ins or relative files. Tests use `node:test` through `test/harness.ts` and `test/expect.ts`, so no test framework is installed.

An optional keyless wire smoke uses a local DSH source checkout and its test-only mock adapter. Set `ALAIRA_DSH_CHECKOUT` to that checkout's absolute path and run `node --experimental-transform-types --no-warnings --test test/hosts/dsh-sdk-real.test.ts`. The checkout needs its dependencies installed. This smoke does not test confinement, a real model, or the complete connector.

The optional Docker SDK tests use `ALAIRA_EVAL_DOCKER` and an immutable image ID in `ALAIRA_REAL_DSH_DOCKER_IMAGE` for the published-runtime cases or `ALAIRA_SDK_DOCKER_IMAGE` for the scripted-runtime cases. A reproducible 0.2.2 fixture is maintained in the DSH checkout under `packages/alaira/sdk-conformance/fixtures/dsh-0.2.2`. Run `node --experimental-transform-types --no-warnings --test test/hosts/dsh-sdk-docker.test.ts`; these cases do not load a real model.

The package includes generated declarations under `types/` for TypeScript consumers. After compiling the core declarations with a compatible TypeScript installation, run `node scripts/sync-types.mjs --from=<declaration-directory>` and commit the result; add `--check` to verify that the committed declarations match. The DSH integration's `tsconfig.alaira-core.json` emits a compatible declaration directory. Neither the core's runtime nor its tests depend on DSH or npm packages.

### Publication of accepted profiles

The ledger acceptance and verification mark commit before the active pointer is written. A gate writer verifies the archive outside the SQLite writer reservation, then compares the exact verified ledger tip and publishes the pointer before releasing that reservation. Rollback publication also compares the full observed pointer, including its marks and undo history. A stale writer must refuse or recover from a fresh snapshot; it cannot reapply an earlier mark merely because the profile digest is unchanged. Initializing the launcher pointer also requires an unchanged ledger tip and an absent pointer.

A crash between ledger commit and pointer replacement can leave an older pointer; the committed ledger is the recovery authority, not a two-file transaction. This ordering applies to the launcher and gate writers sharing one ledger and directory. It does not coordinate manual pointer writes outside that protocol, different ledgers pointed at the same directory, or power-loss durability of the pointer directory.

A task catalog indexes exact id/version pairs without changing their canonical ordering. The campaign reuses internally generated immutable plans for the same catalog instance. Detached plans are reconstructed from their stored seed and ratios, then checked member by member; a matching hash alone does not admit a changed partition.

The campaign binds an acceptance to the pointer observed before baseline evaluation and to that model's latest ledger decision, including its exact mark. This includes a newer committed mark whose pointer projection is still pending. The resulting intent retains the existing ledger-tip precondition and recovery format. New evaluation IDs are opaque and independent of process-local counters; existing IDs remain readable.

Confirmed campaign stops do not dispatch new work on restart. The low-level loop can continue a previous `max_rounds` stop only when explicitly passed a higher limit; the launcher still checks its saved configuration. The loop reconstructs consecutive kept rounds from completed journal entries, including when the process died before recording the patience stop. A failed evidence write interrupts evaluation without discarding known usage or attempting settlement a second time.

`CampaignEvaluator` is serial by default. Trusted embedders may opt in to at most eight concurrent tasks only for adapters that guarantee independent per-task sessions and use scoped policy observations plus an evidence store. The worker limit is per partition: held-in completes before held-out begins. The first observed interruption stops new admission; all dispatched tasks drain and contribute their settled usage. Failure traces and the selected interruption are ordered by the plan, not by completion time. The standard launcher does not enable this mode.

The campaign evidence database records a scoped policy result per completed task when the host supplies one: state and violation count only, with no session ID, prompt, or tool output. Version 2 adds this field to version 1 in a transaction and leaves old observations without an audit claim. Evidence mutations reuse prepared statements without batching reservations or weakening SQLite durability.

A sealed rollback pins the source verification mark as well as the destination. Recovery derives that source from the same-model ledger decision preceding the rollback record, so a later mark for unchanged bytes cannot satisfy an older rollback. This uses the existing record format.

The audited launcher embedding seam can pin the isolated queue width in its run manifest, but ordinary CLI configuration remains serial. A resumed campaign refuses a different width. The DSH SDK adapter preserves observed usage if cleanup fails; it does not publish verification as successful after such a failure.

The campaign journal verifies all retained rows on open. Writes reuse a verified prefix only while SQLite reports no external changes, and compare the rolling digest of any prefix already observed before accepting a changed database. Sequence allocation and promotion markers use a writer transaction. An open journal refuses a rewind or rewrite behind its observed prefix; after reopening there is no external checkpoint with which to detect replacement by an older, otherwise valid journal.

The launcher holds a campaign controller lock in its evaluator campaign directory as well as the configured GPU lock. Controllers with different GPU lock paths cannot evaluate or mutate the same campaign concurrently. This is a launcher property; low-level loop embedders still own their campaign exclusion.

Profile snapshot creation verifies each archived artifact while materializing the exact verified bytes. It no longer reads the archive once for validation and again for copying. If any verification or write fails, the partial snapshot is removed without lending it to an evaluator.

The archive publishes fully written artifact and revision files without replacing an existing digest path. Up to four independent file writes overlap, and a revision is not published if any artifact fails verification. Archive publication needs a filesystem that supports atomic hard links within its archive directory; it does not claim power-loss durability.

The identity index registers archived profiles; it is not the active-profile pointer. Registration merges the latest index under a writer reservation, and identity resolution checks that an index entry refers to an archive of that exact model. A handle does not retain a private stale copy of the index.

Overlay loading reads verified bytes once and builds the complete mount list before notifying a registry. A failed admission publishes nothing; if a registry fails during publication, earlier successful registrations are disposed in reverse order. Cleanup failures are reported rather than silently continuing.

When scoped R2 audit is required, an incomplete baseline policy observation stops the campaign before proposing. An explicit ablation that omits R2 keeps its separate behavior. Metering with positive usage but zero reported calls is not complete.

The launcher promotes the exact archive produced by evaluation instead of applying the candidate patch again. The gate still checks the observed baseline, archive identity, content and ledger tip before publication. Automated promotion writes the authoritative pointer and leaves the explicit archive registration index unchanged; use the pointer to resolve the active revision. Embedders that materialize during promotion may still use the separate materializer contract.

Campaign resumption uses one verified journal snapshot to find pending promotion, the last completed round, the patience streak and prior cost. A recovered promotion supplies the new round cursor explicitly. New durable effects still verify the journal prefix on append.
