# No host process fallback when Docker is unavailable — 2026-11-13

## Claim

When the pinned Docker image cannot be inspected, `DockerEvaluationRunner.openSession` may return an in-memory file workspace for file/Git tasks. That workspace has no `exec` method. The separate `DockerEvaluationRunner.run` path must return `unsupported`; it must not interpret the candidate script in a host shell.

## Evidence

- Added a regression to `packages/alaira/task-suite/tests/native-workspace.spec.ts` that checks the fallback session exposes no `exec` method and that a `runner.run` script cannot create a host-side sentinel.
- `native-workspace.spec.ts`: **3 passed, 1 skipped**. The skipped case requires `ALAIRA_EVAL_GIT`.
- Compiled Loader route fixture: **1 passed, 25 skipped by filter**. Proposer budget fixture: **1 passed, 18 skipped by filter**. Neither runs live QVAC inference.
- Docker OS boundary rerun passed **1/1** in `packages/alaira/userland/tests/docker-isolation.spec.ts`, using the already-local `node:24.22.1-alpine3.23` image at `sha256:d2815da25ecf999b4562d2b66e96ebc1fb0e1ceb037d97fa265f9c6c3f489875`, with `--pull=never`.
- The isolated scripted-model route passed **1 test** in `packages/alaira/task-suite/tests/model-evaluation.spec.ts` (28 tests skipped by the name filter). This exercises `run_isolated` with a fixture, not model inference.
- `model-evaluation.spec.ts` + `sealed-receipt.spec.ts`: **40 passed, 2 skipped**. Typecheck build: **5 passed, 0 failed, 0 skipped**. Lineage/export suites: **9 passed**; lineage card UI: **5 passed**.
- The default sandbox initially denied access to Docker's named pipe. The reruns used approved elevated execution, with Docker variables scoped to those individual test commands. No image pull, model load/download, API call, or training run occurred.

## Limits

The Docker tests provide current evidence for the tested OS boundary and isolated scripted route using synthetic fixtures. They do not prove adversarial process separation between proposer and evaluator, direct attacks against all hidden partitions, resistance to attacks outside the userland tool effect, or scientific performance. There is still no valid local model baseline, live campaign, or C0–C7 result.
