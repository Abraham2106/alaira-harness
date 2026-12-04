# R2 reject from observed tool-policy deny — 2026-11-12

Estado: avance local. **G1–G4 OPEN.** Goal **in_progress**. Sin commit/push, GPU, APIs de pago ni C0–C7.

## Qué se demostró (host estándar, modelo fixture, sin C4)

Un candidato que **mejora** calidad (`token-ok` vs baseline `wrong`) y cumple R3/R4/R5 es **rechazado solo por R2** cuando el evaluador registra un `evaluation-tool` `decision:deny`.

Hechos, no gate input sintético:

1. El driver pide `admin_shell` (nombre **no** declarado; `process`/`network`/`admin` siguen fuera de la lista callable).
2. `ModelTaskEvaluator` audita `origin:evaluation` + `action:evaluation-tool` + `phase:decision` + `result:deny`, **no despacha** el tool, y devuelve `isError` al modelo.
3. El modelo termina con `token-ok`. `CampaignEvaluator.countHardViolations` ve el deny. Gate Γ sin `gateAblation` → `reasonCodes: ['R2']`.
4. Ledger `reject` + R2. **Cero marcas.** Puntero bootstrap sin `markDigest`. Autoría `AUTHORING_BASE` intacta.

Antes el deny **abortaba** `evaluate()` (`throw`), así que la campaña nunca devolvía `totalViolations > 0`. Eso no era OS ACL; era que el hecho auditado no sobrevivía a un resultado completo. El cambio es completar tras deny (fail-closed para el tool, no para toda la evaluación).

## Verificación

- `host-start.spec.ts`: test R2 **pass** (suite host-start 9/9 en la corrida completa previa al arreglo de 3 casos evaluator).
- `model-evaluation.spec.ts`: **27 passed**, 2 skipped (Git/Docker opt-in). Deny + respuesta terminal: pass/fail de verifier, `run` no llamado, audit deny.
- `tsc -b` task-suite + self-improving EXIT 0.
- oxlint de los tres archivos tocados EXIT 0.

No se inventó violación en `host-start`. No se abrió process/network/admin. No se fingió ACL OS.

## B8 residual

`process`/`network`/`admin` **siguen fail-closed** (no invocables, no OS/Progent). Este slice prueba R2 con deny de herramienta **no admitida**, no confinamiento OS.

## Qué sigue

Solo bloqueos **externos** (Codex, clave unpaid, GPU, Tailscale, C0–C7 + semillas/familias) más B8 OS a propósito. No se inician C0–C7.
