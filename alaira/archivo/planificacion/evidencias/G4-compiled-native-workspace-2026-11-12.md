# Compiled task-suite lib native workspace — 2026-11-12

**Not G4 C0/C1/C2/C6 PASS.** G1–G4 remain **OPEN**. stories260K C0 was **not** rerun as PASS.

## Bundle

`tsc -b packages/alaira/task-suite` then `pnpm --filter @deepseek-ai/dsh-alaira-task-suite run bundle`.

| File | Bytes | gzip (tsdown) |
| --- | ---: | ---: |
| lib/index.js | 111750 | 29.44 kB |
| lib/runner-Ck8YSOCH.js | 17322 | 5.01 kB |
| lib/verifier-child.js | 770 | 0.41 kB |
| **total** | **129842** | **129.84 kB reported** |

Previous `lib/index.js` was 109922 bytes. `NativeEvaluationSession` is exported from the public package entry.

self-improving still imports `@deepseek-ai/dsh-alaira-task-suite` (not inlined); no extra bundle.

## Compiled tests (lib, not src)

`compiled-evaluator-smoke.mjs`: text fixture pass, 1 step.

`compiled-native-workspace.mjs` via Node package main:

- `openSession` → `NativeEvaluationSession` when Docker inspect fails
- files-greeting 1.0.0 pass (correct) / fail (wrong)
- git-snapshot 1.0.0 and 1.0.1 pass with git.exe

## Live G4/C0 runner

`g4-openrouter-campaign-host.mjs` loads `packages/alaira/task-suite/lib/index.js`. That compiled `openSession` now uses Docker only if image inspect succeeds; otherwise native map. Files/git would complete on the artifact, not `workspace unsupported`. `run_isolated` still needs Docker.

Next remains unpaid capable model / GPU. `pairedStats` stay null.
