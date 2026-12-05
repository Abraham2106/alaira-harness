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

The built-in DSH SDK path in `alaira run` still lacks a trusted audit source for evaluator-policy decisions. It records `gate.r2AuditCoverage: "unavailable"` in the run manifest and rejects promotion with `R2` and `r2-audit-unavailable` even if every observed counter is zero. SDK notifications and candidate patches cannot supply that coverage. Standalone `alaira eval` remains available for measuring task scores and token use; it does not promote profiles. This guard does not itself instrument SDK policy or certify isolation.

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
