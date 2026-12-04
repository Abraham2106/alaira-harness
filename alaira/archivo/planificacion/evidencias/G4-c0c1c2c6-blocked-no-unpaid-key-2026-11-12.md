# G4 C0/C1/C2/C6 intermedio — BLOCKED, sin clave unpaid — 2026-11-12

Estado: **G4 OPEN**. Recibo BLOCKED válido. Sin commit ni push. Sin Pro, sin cuentas nuevas, sin Nemotron/GPU. No es validación vs paper.

## Clave / cuota

No hay clave unpaid ya configurada en el env autorizado del proyecto ni en Process/User/Machine:

- `OPENROUTER_API_KEY` / `OPENROUTER_API_KEYS`: ausentes
- `OPENCODE_API_KEY`: ausente
- `ALAIRA_LIVE_OPENROUTER`: ausente
- `.env` del repo: no existe
- `apps/desktop/.env.windows`: no menciona esas variables ni `sk-or-` / `oc_sk_`
- `%USERPROFILE%/.openrouter` y `.opencode`: no existen

Requisito para reintentar el runner: una clave **ya existente** OpenRouter `:free` (`sk-or-…`) y/o OpenCode Zen free (`oc_sk_…`) en el entorno, con cuota unpaid restante. No se creó cuenta ni se pagó.

## Qué no se corrió

`.runtime/g4-openrouter-live.mjs` / `g4-openrouter-campaign-host.mjs` no se ejecutó (no hay secreto que inyectar). C0, C1, C2 y C6 quedan **BLOCKED**, no omitidas. C3/C4/C5/C7 fuera de slice. Stats pareadas `null`. Recibos 2026-11-11 siguen FAIL/BLOCKED y no cierran G4.

JSON: [G4-c0c1c2c6-blocked-2026-11-12.json](G4-c0c1c2c6-blocked-2026-11-12.json)

## Pivot del mismo slice

Verificación HTTP/browser de linaje y controles de campaña en home aislado (`alaira-campaign-ui-home-*`, nunca `.dsh-home`). Stub start, no campaña G4. [Campaign-ui-isolated-home-http-2026-11-12.md](Campaign-ui-isolated-home-http-2026-11-12.md)
