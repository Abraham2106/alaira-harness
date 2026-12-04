# Fixture git-snapshot honesto (evaluador, no G2 live) — 2026-11-12

Estado: avance local. **G2 sigue OPEN.** Sin commit ni push. Sin Codex/Nemotron/GPU en este slice.

## Diagnóstico previo (sigue siendo historia)

[WP4.5](WP4.5-git-snapshot-diagnosis-2026-11-11.md): hash `9f4b1500…` era captura **noop** (porcelain vacío). `git-snapshot@1.0.0` pedía ` M src/greeting.txt` sin sembrar el archivo: un add honesto da `??`, no `M`. El receipt live [G2-codex-2026-11-11.json](G2-codex-2026-11-11.json) es 5/5 con 1.0.0 skipped — no es 6/6.

## Cambio

- **1.0.0**: add no rastreado. Prompt público nombra `Hello, Alaira!`. Verifier espera `?? src/greeting.txt`. Sin seed del archivo.
- **1.0.1**: modify rastreado. Seed `Hello\n`. Prompt nombra el mismo saludo. Verifier espera ` M src/greeting.txt`.
- Runner live `.runtime/g2-codex-suite.mjs`: ya no salta 1.0.0; escribe `G2-codex-live.json` (no se ejecutó). Receipt 2026-11-11 intacto.

## Verificación (sin modelo)

```powershell
node node_modules/vitest/vitest.mjs run packages/alaira/task-suite/tests/git-snapshot-fixture.spec.ts packages/alaira/task-suite/tests/task-suite.spec.ts packages/alaira/task-suite/tests/git-snapshot.spec.ts
```

Sin `ALAIRA_EVAL_GIT`: 62 pass / 3 skip. Con Git nativo en `C:/Program Files/Git/cmd/git.exe`: **16/16** en fixture+snapshotter, known-good PASS y noop FAIL vía `GitSnapshotter.capture` → `evaluateTask`.

`tsc -b` task-suite EXIT 0; oxlint EXIT 0; bundle 128,01 kB; README EN/ZH emparejado.

Esto **no** es Codex 6/6 ni baseline GPU.

## G2 permanece OPEN

Falta: suite live Codex de los 6 revisados (o fail documentado); baseline Nemotron r=2 con fixture ya honesto; C0–C7.
