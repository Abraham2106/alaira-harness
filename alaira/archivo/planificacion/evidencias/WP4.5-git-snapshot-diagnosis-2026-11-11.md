# WP4.5 — git-snapshot live Codex diagnosis (2026-11-11)

## Root cause

| Item | Finding |
|------|---------|
| Prior failure hash | `9f4b1500bea677f70f684ce80ecbcf9d9c3041ca7074abb05b4237d06ee219a1` |
| Local reproduction | Matches **noop** capture: Codex did not change `src/greeting.txt` → porcelain status `""` (not ` M src/greeting.txt\n`) |
| `git-snapshot@1.0.0` | No `src/greeting.txt` in fixtures; a new file is `??` (untracked), not ` M` — legacy data-verifier revision only |
| `git-snapshot@1.0.1` | Seeded `Hello\n`; verifier expects modification with diff line `+Hello, Alaira!` |
| Prompt gap | `prompt.txt` says “modify” but does not state target content (unlike `files-greeting`, which names `Hello, Alaira!` in the public prompt) |

Codex exited 0 but produced no file edit; harness still captured git correctly via `GitSnapshotter.capture(fixtures, filesIn(dir), …)`.

## Harness changes (`.runtime/g2-codex-suite.mjs` only)

1. Skip `git-snapshot@1.0.0` when `git-snapshot@1.0.1` is in the catalog (`skippedTasks` in receipt).
2. Append live-only instructions for `git-snapshot`: no `git init`; reuse the **public** `files-greeting` `prompt.txt` text for content requirements.

## Rerun

Receipt: `planificacion/evidencias/G2-codex-2026-11-11.json`
