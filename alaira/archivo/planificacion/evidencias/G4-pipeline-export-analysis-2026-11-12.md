# Pipeline verification: fixture campaign → ledger → export → protocol analysis — 2026-11-12

**Not a scientific result. Not C0–C7.** G1–G4 remain **OPEN**. `pairedStats` in the 2026-11-12 preregistration stay **null**. No unpaid key; no model API; no GPU.

## What ran

Standard-host fixture campaign in an isolated temp home (`alaira-pipeline-export-*`, never `.dsh-home`):

1. Costly overlay → ledger **reject** (R3).
2. Cheaper quality overlay → ledger **accept** + **verification-mark**.
3. Product `exportLineageJsonl()` on that same ledger.
4. HTTP handler `resolveSelfImprovingLineageExportHttp` — body/sha256/records **identical** to the service export.
5. `consumeSanitizedLineageJsonl` then `evaluateSyntheticPairedStudy` on **labeled synthetic** paired vectors (`synthetic-fixture-not-preregistered`).

Vitest: `packages/alaira/protocol/tests/lineage-export-analysis.spec.ts` 1/1; `packages/alaira/self-improving/tests/pipeline-export-analysis.spec.ts` 1/1 (23.9 s total).

## Export vs real ledger

Matched. JSONL contained candidate **decisions**, 64-hex **digests**, and at least one **verification-mark**. Omitted by design: `partitionMetrics`, `heldOut`, `sealedDecision`, `apiKey`, seeds, audit envelopes. `forbiddenHits` empty.

Export cannot recover per-task pass vectors (sanitized). Protocol stats therefore used **synthetic** pairs, not preregistered outcomes.

## Synthetic analysis (pipeline only)

Seed `g4-pipeline-verification-synthetic-2026-11-12`, 4000 resamples. Holm adjusted p = `[1, 0.75, 1]`. These numbers **must not** be copied into G4-preregistration as results.

## Unpaid key

Rechecked Process/User/Machine + `~/.openrouter` / `~/.opencode` without printing secrets: **none**. Pilot C0–C6 not run.

## Remaining

Execute C0/C1/C2/C6 on pilot digest `c62bfd88…` when an unpaid key exists. Paper-scale 120 blocked on TB2/SWE. B8 process/network/admin fail-closed. G1–G4 OPEN.
