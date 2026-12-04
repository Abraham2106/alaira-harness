# Reconciliación goal vs paper (Nivel B/C) — 2026-11-12

Corte: código local `alaira/main` + recibos 11–12 nov. **G1–G4 OPEN.** Sin porcentaje. Sin campañas nuevas. HEAD histórico `e1977159d6` con trabajo local sin commit.

Fuente de criterios: [REPORTE-ESTADO-VS-PAPER-2026-11-11.md](../REPORTE-ESTADO-VS-PAPER-2026-11-11.md) §9.

## P1 del 11 nov (código actual)

| P1 11-nov | ¿Sigue siendo cierto? | Cita |
| --- | --- | --- |
| Host sin `modelHook` → parche scripted silencioso | **Falso ahora.** `createProposer` pasa `modelHook: createDefaultModelProposerHook`. Sin driver no hay hook; no hay fallback silencioso a scripted en esa rama. | `host-start.ts` ~417–437 |
| `messages: []` y overlay no cargado | **Falso ahora como ruta de evaluación.** El template sigue `messages: []`; `withProfileRequest` lo sustituye por sistema = overlays + tools callables. | `host-start.ts` ~288–321 |
| Candidatos sobre el mismo `gitRoot` | **Falso ahora.** `evaluatePatches` usa `withCandidate` + snapshot de la misma base. | `host-start.ts` ~375–379 |
| R5 `completed: required` precalculado en host | **Falso ahora.** Conteos observados en `CampaignEvaluator` (required/completed/withinLimits/errorOrUnsupported). | `campaign-evaluator.ts` ~357–378 |

## P2 del 11 nov

| P2 | Estado | Cita |
| --- | --- | --- |
| Prompt del proposer pierde diagnóstico | **Parcial.** Ahora incluye `Held-in evidence JSON` + aviso de no-instrucción. Sigue sin trayectoria conductual completa. | `model-json.ts` ~107–117 |
| Firma causal heurística | **Sigue.** `inferMechanism` por palabras tool/guard/prompt. | `miner.ts` ~86–96 |
| Comparabilidad `samePlan: true` y costo en ms | **Falso ahora** (tokens + digests de plan/modelo/evaluador). No certifica pesos remotos. | [Comparabilidad-R1](Comparabilidad-R1-2026-11-12.md), [Costos-tokens-proposer](Costos-tokens-proposer-2026-11-12.md) |

## Nivel B — MVP integrado local

| # | Criterio | Estado | Recibo / recurso faltante |
| --- | --- | --- | --- |
| B1 | Composición reproducible, flag, disabled | **proven** (Loader fixture, `enabled` omitido = false) | [Loader-host-integrado](Loader-host-integrado-2026-11-12.md) |
| B2 | Modelo local real + suite honesta | **blocked** | GPU/Nemotron prohibido aquí; Codex live 0/6 cuota Pro ([G2-codex-live.json](G2-codex-live.json)); fixture git-snapshot **proven** ([G2-git-snapshot-fixture-honesto](G2-git-snapshot-fixture-honesto-2026-11-12.md)) |
| B3 | Proposer con evidencia held-in y parches admitidos | **incomplete** | Hook + JSON de evidencia en fuente; minero heurístico; no hay campaña con modelo real |
| B4 | Executor carga perfil declarado; digests | **proven** (fixture) | [Perfiles-aislados-R5](Perfiles-aislados-R5-2026-11-12.md), overlays/tools |
| B5 | Candidatos desde la misma base; no contaminan usuario | **proven** (fixture, homes aislados) | snapshots; nunca `.dsh-home` en slices 12-nov |
| B6 | Aceptar benéfico / rechazar regresivo (controlado) | **proven** (fixture; no nativo) | [B6 sin C4](B6-accept-reject-sin-C4-2026-11-12.md); [R2 deny](R2-reject-policy-deny-2026-11-12.md); falta modelo nativo |
| B7 | R1–R5 observados, plan comparable, costo estable | **proven** (fixture) | R1/R2/R3/R5 + tokens; no certifica pesos |
| B8 | Rechazo auditado de escrituras/particiones/límites | **incomplete** | El bundle runtime de userland se reconstruyó y fijó; test Docker sobre `lib/index.js` compilado **1/1**, con una base real del paquete `ExperimentLedger` en fixture aislado: lectura/escritura de contenedor denegadas, hash/tip sin cambios. I1–I3 parciales: raíz externa, aislamiento proposer/evaluator, almacenes de particiones reales y ledger activo del home faltan; no hay ACL OS/Progent. [B8](B8-preflight-fail-closed-2026-11-12.md) |
| B9 | Promoción, marca, crash, rollback | **proven** (fixture SQLite/Loader) | [Promocion-atomica](Promocion-atomica-2026-11-12.md), [Rollback-durable](Rollback-durable-2026-11-12.md) |
| B10 | Sealed independiente, presupuesto, sin fuga | **proven** (fixture) | [Sealed-independiente-presupuesto](Sealed-independiente-presupuesto-2026-11-12.md); **blocked** e2e GPU = G3 |
| B11 | Linaje + export sin secretos | **proven** (fixture campaign ledger) | Export de producto sobre ledger real reject+accept+marca, sanitizado ([pipeline](G4-pipeline-export-analysis-2026-11-12.md)); UI stub previa; no hay linaje de modelo nativo |

`build:check` host+client EXIT 0: [Build-check-agregado](Build-check-agregado-2026-11-12.md).

## Nivel C — científico

| Criterio | Estado | Recurso faltante |
| --- | --- | --- |
| Suite representativa (TB2/SWE, no solo 6 tareas) | incomplete | Alaira-owned **16** (8/4/4); paper 120/60/40 BLOCKED sin TB2/SWE licenciado |
| Potencia; r,K,T,rho,n_sl prerregistrados | **diseño listo** / ejecución pending | [G4-preregistration-2026-11-12](G4-preregistration-2026-11-12.md); piloto underpowered (n_disc máx. 6) |
| ≥1 modelo local y ≥1 API, familias distintas | blocked | GPU/Nemotron; clave unpaid OpenRouter/OpenCode; IDs API no pinneados |
| ≥3 semillas independientes del proposer | **nombradas, no corridas** | alpha/beta/gamma 2026-11-12 |
| C0–C7 Tabla V | blocked / prerregistrado | las 8 condiciones + 2 brazos C6 en JSON; ejecución BLOCKED |
| Inflación, costo, transferencia, late regressions | incomplete | sin vectores pareados de estudio; pipeline sintético no cuenta |
| McNemar/Holm/bootstrap con datos | **pipeline proven / study blocked** | consumidor JSONL + vectores sintéticos etiquetados; `pairedStats: null` |

## Puertas

| Puerta | Estado | Por qué |
| --- | --- | --- |
| G1 | OPEN / deferred | Tailscale/RC |
| G2 | OPEN | Codex 0/6 usage cap; baseline Nemotron no re-ejecutada (GPU stop) |
| G3 | OPEN | sealed GPU e2e no corrido |
| G4 | OPEN | sin clave unpaid; no paper validation |
| Goal overall | **in_progress** | no complete |

## Qué queda local vs externo

**Local sin claves/GPU/Codex:** B8 sigue incompleto aunque el bundle compilado y el acceso aislado a una base `ExperimentLedger` fixture ya se verificaron. El patch Web configura el ledger en `DSH_HOME/alaira/experiment.sqlite`, pero self-improving está apagado por defecto y la persistencia desde el host de producto aún no está verificada. La UI compilada anunció ready en 3082, pero el loopback autenticado no fue verificable desde este sandbox. Quedan raíz externa, aislamiento de roles, stores del home de producto y ataques I1–I3 adicionales. Preregistro C0–C7 escrito; no hay campaña adicional sin recurso.

**Externo:** cuota Codex; clave unpaid OpenRouter/Zen; GPU/Nemotron; Tailscale; **ejecución** C0–C7 + TB2/SWE.

## Siguiente slice

cursor-agent piloto **BLOCKED** (CLI unauthenticated + Pro). Lib nativo files/git listo cuando haya driver unpaid. n=120 espera TB2/SWE. No ACL OS.
