# G4 cursor-agent pilot — BLOCKED — 2026-11-12

**Not C0/C1/C2/C6 PASS.** G1–G4 remain **OPEN**. stories260K C0 stays 0/6. `pairedStats` not filled. No OpenRouter purchase. No Nemotron/GPU. User llama-server not touched. No commit/push. No API keys printed.

## cursor-agent usable?

**No.** Installed `2026.11.11-043ef28`. No `CURSOR_API_KEY` in Process/User/Machine.

| Check | Result |
| --- | --- |
| `whoami` text | logged in (email redacted) |
| `status --format json` | `unauthenticated`, no access/refresh tokens |
| `about` | Subscription **Pro** (paid) |
| isolated `-p` ask smoke | exit 1: **Authentication required** (no stream, no tools, no usage) |

That is not the Nov 11 working login path. Pro is a paid/metered plan (same class as Codex Pro cap). **No `agent login`**, no key, **no C0–C6**.

## Conditions

| Condition | Status |
| --- | --- |
| C0 | **BLOCKED** |
| C1 | **BLOCKED** |
| C2 | **BLOCKED** |
| C6 | **BLOCKED** |

`skipChatSmoke` honored (no web chat). Catalog evaluation not started. files/git NativeEvaluationSession **not** exercised this slice. Pilot digest remains `c62bfd88…`.

## Next

Unpaid capable model or GPU authorization. Native workspace + compiled lib still available when a driver exists.
