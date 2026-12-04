# Linaje/campaña en home aislado (browser + HTTP) — 2026-11-12

Estado: avance local del MVP. G1–G4 abiertas. Sin campaña G4. Sin `.dsh-home`. Sin GPU.

## Qué se verificó

Home temporal `alaira-campaign-ui-home-*` (`DSH_HOME` aislado). Rutas reales de `resolveSelfImproving*Http`:

| Modo | status | start | panel |
| --- | --- | --- | --- |
| enabled (browser) | 200 | 200 stub `tau_par` | 200 sanitizado |
| disabled | 404 | 404 | 404 |
| sealed | 200 | 409 `campaign-mode-required` | 200 |
| busy | 200 | 409 `campaign-already-running` | 200 |

Browser: clics GET status, POST start, GET panel en `http://127.0.0.1:55661/probe`. Start **no** ejecuta Algorithm 1 ni C0–C7.

Loader HTTP (vitest): **5/5** en `campaign-http-isolated.spec.ts` (401 sin auth, 404 flag off, 200 stub, 409 sealed/busy). Oxlint EXIT 0.

JSON: [Campaign-ui-isolated-home-2026-11-12.json](Campaign-ui-isolated-home-2026-11-12.json)
