# Minero P2 — diagnósticos de referencia (no trayectoria) — 2026-11-12

Estado: avance local. **G1–G4 OPEN.** Goal **in_progress**. Sin commit/push, GPU ni campañas.

## Qué puede y no puede afirmar el minero

**Puede:** a partir del **primer check fallido** (`id` + `detail` de `HeldInFailureTrace`), etiquetar `instruction` | `tool-misuse` | `environment` | `unclassified`. Tres fixtures de referencia comparten el tipo genérico `verifier:output` y producen φ, `signatureKey`, JSON de evidencia y prompts de proposer **distintos**. Held-out/sealed ids y marcadores (`heldOutTasks`, `dsl:`) siguen `VISIBILITY_DENIED`.

**No puede:** reconstruir la trayectoria del agente, separar síntoma/causa/mecanismo más allá de esas palabras en el check, ni certificar que el diagnóstico sea causalmente verdadero. `basis` es siempre `first-failing-check-id-and-detail`.

## Verificación

```powershell
pnpm exec vitest run packages/alaira/proposer/tests/miner-proposer.spec.ts packages/alaira/proposer/tests/model-json.spec.ts
```

**2 archivos / 7 pruebas**, EXIT 0. `tsc -b` proposer EXIT 0; oxlint EXIT 0; bundle 29,30 kB. README EN/ZH emparejados.

## Tras este slice

El trabajo local de ingeniería del reporte (orden 1–5) está cubierto con honestidad. Lo que queda para el goal son **bloqueos externos**: cuota Codex, clave unpaid OpenRouter/Zen, GPU/Nemotron, Tailscale/G1, estudio C0–C7 + 3 semillas + familias local/API. `process`/`network`/`admin` siguen fail-closed.
