# Runner bound to preregistration 2026-11-12 (dry-run) — 2026-11-12

Estado: **ejecutable, no ejecutado.** G1–G4 **OPEN.** Sin GPU, sin APIs de pago, sin llama-server tocado.

## Clave unpaid

No hay `OPENROUTER_API_KEY` / `OPENROUTER_API_KEYS` / `OPENCODE_API_KEY` en Process, User ni Machine. No hay `~/.openrouter` ni `~/.opencode`. `.env.windows` de desktop no define esas variables ni `sk-or-`/`oc_sk_`. **No se imprimió secreto.** C0/C1/C2/C6 live **no** se lanzaron (BLOCKED por clave).

## Dry-run (exit 0, `modelCalls: 0`)

```
node .runtime/g4-prereg-bind.mjs --dry-run
node .runtime/g4-openrouter-campaign-host.mjs --dry-run
node .runtime/g4-openrouter-live.mjs --dry-run
node .runtime/g4-local-gpu-prereg-entry.mjs
```

Imprime: C0–C7 (+ dos brazos C6), `catalogHash` `b2d7e120…` (6 tareas en disco = JSON), `pilotDigest` `c62bfd88…`, semillas alpha/beta/gamma. Confirmatorio 16 **no** seleccionado.

## Ligadura

`g4-openrouter-live.mjs` y `g4-openrouter-campaign-host.mjs` leen `G4-preregistration-2026-11-12.json` (catálogo, seed, r/K/T/ρ, tauPar, K, ablaciones). El entry GPU local queda **unused** y no carga pesos.

Vitest `packages/alaira/protocol/tests/g4-prereg-2026-11-12.spec.ts`: digest JSON = catálogo en disco. Sin outcomes.

## Siguiente

Correr C0/C1/C2/C6 piloto cuando exista clave unpaid. TB2/SWE para n=120. B8 fail-closed.
