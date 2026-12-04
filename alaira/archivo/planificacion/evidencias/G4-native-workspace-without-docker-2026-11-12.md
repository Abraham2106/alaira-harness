# Native files/git workspace without Docker — 2026-11-12

**Not G4 C0/C1/C2/C6 PASS.** G1–G4 remain **OPEN**. `pairedStats` stay **null**. The stories260K C0 (0/6) is **not** rewritten.

## What blocked the workspace

`ModelTaskEvaluator` opens a session for files/git. `DockerEvaluationRunner.openSession` always called `DockerEvaluationSession.open`, which throws `Evaluation workspace is unsupported` when `docker image inspect` fails (missing executable or image). That is Docker absence, not a verifier fail.

Protocol does **not** require Docker for file-set / git-snapshot catalog tasks: those use `EvaluationFiles` + `GitSnapshotter` (throwaway repo). Docker remains for `run_isolated` / OS confinement (not invented here).

## Change

When image inspect fails, `openSession` uses `NativeEvaluationSession` (in-memory map). Git still fail-closed if `git.exe` is missing (`unsupported`, 0 steps). No OS ACL.

## Proof (fixture model, no GPU)

Vitest `native-workspace.spec.ts`: 3 passed, 1 skipped (git-missing branch). Live `.runtime/g4-native-workspace-eval.mjs`:

| Task | Status | Steps |
| --- | --- | --- |
| files-greeting@1.0.0 correct | pass | 2 |
| files-greeting@1.0.0 wrong | fail | 2 |
| git-snapshot@1.0.0 | pass | 2 |
| git-snapshot@1.0.1 | pass | 2 |

Completes on the artifact, not on missing workspace.

## Remaining

C0 scientific local family still blocked: stories260K context 256; no instruction model; no unpaid API; Nemotron GPU forbidden. Bundled `task-suite/lib` is stale until a later bundle; source + this live script use the fallback.
