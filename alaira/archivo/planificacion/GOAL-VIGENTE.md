# Objetivo vigente — Alaira Harness

## Objetivo activo desde el 2026-11-15

El objetivo vigente es [GOAL-RSI-HIBRIDO-2026-11-15.md](GOAL-RSI-HIBRIDO-2026-11-15.md), con la arquitectura de [ADR-D3](decisiones/ADR-D3.md): núcleo Alaira sin imports de DSH, conector DSH por puntos de extensión documentados, delta del fork en cero e integración opcional con Hermit. Sus hitos H0–H6 y criterios de aceptación sustituyen al plan de olas 0–4 del WBS v2 como guía de trabajo.

Las secciones siguientes son registro histórico del objetivo anterior. Sus evidencias siguen siendo válidas en su alcance; sus restricciones de privacidad, GPU, datos del usuario, atribución MIT y ejecución directa sin subagentes se mantienen. Las puertas G1–G4 no se declaran cerradas por este cambio.

## Avance — fuentes editables y propuestas vacías, 2026-11-13

El proposer recibe prompts/skills acotados y verificados del snapshot base. Tres controles nativos conservados:01 se detuvo por JSON inválido;02 no degradó la baseline y rechazó un candidato más costoso;03 produjo baseline3/5, pero el proposer repitió literalmente la fuente y el candidato volvió a3/5. Ninguno promovió un perfil. Todos descargaron el modelo sin error. Se añadió rechazo temprano de propuestas sin cambios, con12pruebas del proposer correctas y compilación focal; la integración anterior pasó21pruebas y tsconfig.host completo. No atribuir la corrección posterior a recibos previos. Promoción nativa y estudio siguen abiertos; objetivo activo.

Evidencia: `planificacion/evidencias/Proposer-fuentes-editables-2026-11-13.md`.

## Avance — archivo reproducible del candidato, 2026-11-13

Campaña nativa03:10observaciones durables y2artefactos del candidato rechazado reconstruidos/verificados después del cierre. Índice y puntero mantienen baseline. Referencias de evaluación en journal; fallo/replay verificados con fixtures. Objetivo completo sigue en curso; no cierre del MVP ni de C0–C7.
Evidencia: `planificacion/evidencias/Candidatos-y-resultados-durables-2026-11-13.md`.

## Avance nativo verificado — 2026-11-13

Piloto texto6/6 y baseline mixta5/5 completados. Dos rondas nativas de una propuesta/candidato terminaron rechazo R1/R3 y keep del perfil. La segunda validó ledger=journal y pointer=baseline, cleanup confirmado.4218tokens incluyendo caché y proposer. Resultado negativo válido de ingeniería, no mejora ni C0–C7. Promoción/sealed/recuperación nativos y estudio siguen sin cierre.
Evidencia: `planificacion/evidencias/Campana-nativa-rechazo-2026-11-13.md`.

## Continuación — semillas del proposer conectadas, 2026-11-13

status: **in_progress**; objetivo completo conservado.
implementation: configuración → semilla nativa llama.cpp → journal por candidato; rechazo de cambio al reanudar y de drivers sin soporte. Sin inferencia live ni resultados científicos nuevos.
verification: suites focales **74 passed, 1 skipped**; compilación focal y bundles actualizados.
evidence: `planificacion/evidencias/Proposer-semillas-nativas-2026-11-13.md`.

## Continuación — R5, aislamiento Docker y fallback seguro, 2026-11-13

status: **in_progress**; G1–G4 **OPEN**; sin commit/push.
implementation: recibo R5 sealed legible tras reabrir SQLite; fallback sin Docker limitado a workspace de archivos en memoria; `runner.run` rechaza scripts en el host.
verification: `native-workspace.spec.ts` **3 passed, 1 skipped**; Docker OS isolation **1/1** con imagen local fijada por digest y `--pull=never`; ruta `run_isolated` scripted **1 pasada**. Typecheck **5/5**, evaluación + recibo **40 passed, 2 skipped**, lineage/export **9/9**, card UI **5/5**. Todas las rutas de modelo/proposer son fixtures; no hubo inferencia live.
remaining MVP: modelo local utilizable; campaña live; separación adversarial completa de procesos/acceso; export y recuperación de extremo a extremo.
remaining científico: C0–C7, 3 seeds independientes por condición, familias local/API distintas y análisis pareado. El piloto anterior `stories260K` falló 0/6 y no es baseline.
evidence: `planificacion/evidencias/No-fallback-host-sin-Docker-2026-11-13.md`; `planificacion/evidencias/Recibo-fallo-sealed-runtime-local-2026-11-13.md`; `planificacion/evidencias/G4-cpu-tiny-c0-2026-11-12.md`.

## Goal de cierre — B8 userland aislado en Docker (prueba fixture), 2026-11-12

status: in_progress; G1–G4 **OPEN**; sin commit/push.
implementation: preflight, tools, guards y verifiers van por `UserlandIsolatedExecutor` + `DockerEvaluationRunner`; sin fallback host; process/network/admin rechazados; recibos hash-only. El bundle de runtime `userland/lib/index.js` se regeneró desde TypeScript y su SHA-256 quedó fijado en `harness-profile/src/integrity.ts`. Bundle Web acepta el par de env vars Docker sin activar self-improving por defecto. Launcher fija root, verifica 12 artefactos y configura el runner solo si inspecciona la imagen local fijada por digest; no hace pull. `CampaignEvaluator.toProposerView` y host/loop entregan solo métricas y trazas held-in; la pertenencia de cada traza se valida y se rechazan campos held-out/sealed y hashes/semillas en el payload del proponente.
verification: Docker real compilado 1/1 (test importa `userland/lib/index.js`; cuatro superficies; decoys D_ho/D_sl no visibles en `/work`; un ledger SQLite válido de `ExperimentLedger` no visible, hash/tip intactos y escritura denegada); userland 11/11; host-start + kernel-integrity 11 pasaron, 1 omitido; self-improving 18/18; suite completa `apps/cli/tests/alaira-self-improving.spec.ts` 25/25 (sin inferencia/servicios externos); integridad + particiones/proposer/self-improving 33/33; `tsc -b` + `tsdown` EXIT 0; launcher encontró la imagen local; dev Web anunció ready en 3081, Vite terminó con advertencia de chunk grande.
remaining local: verificar UI autenticada/funcional: el CLI compilado anunció ready en 3082 con home aislado, pero sandbox bloqueó loopback y el intento elevado expiró; listener de 3080 quedó intacto; cerrar raíz externa y edición fuera de Σ (I1); proceso aislado proposer/evaluator y ataques sobre almacenes reales D_ho/D_sl (I2); escritura fuera de Σ y bypass CLI con registro (I3). El patch Web apunta estáticamente a `DSH_HOME/alaira/experiment.sqlite`, con self-improving apagado por defecto; aún falta probar persistencia desde el host de producto.
follow-up proposer/host estándar: `llmProviderForDriver` conserva el provider `alaira-*`; el host valida antes de abrir almacenamiento que haya ruta directa completa o ambos hooks, exige catálogo absoluto e identidad exacta, y la guía incluye el overlay Web de opt-in; el default sigue desactivado. `host-start` + pins de integridad pasaron 17 tests y omitieron 1 caso Docker; Loader con `lib/index.js` compilado pasó 1 test de ruta QVAC con 11 requests y una propuesta. TypeScript, bundles y par EN/ZH pasaron. Esto no cubre inferencia QVAC nativa, ejecución de campaña desde una Web real ni mejora medible.
remaining blocked: modelo/inferencia y condiciones C0–C7 con recursos sin costo; TB2/SWE y análisis de potencia; Tailscale; 3 seeds y familias local/API.
evidence: planificacion/evidencias/B8-preflight-fail-closed-2026-11-12.md

## Goal de cierre — G4 cursor-agent piloto BLOCKED, 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: cursor-agent 2026.11.11-043ef28; sin CURSOR_API_KEY; no login; no C0–C6
verification: status JSON unauthenticated; about Subscription Pro; smoke `-p` Authentication required; pairedStats no escritos
remaining local: B8 process/network/admin fail-closed
remaining blocked: sesión CLI usable unpaid; modelo instrucción unpaid; GPU Nemotron; Codex Pro cap; Tailscale; TB2/SWE
evidence: planificacion/evidencias/G4-cursor-pilot-blocked-2026-11-12.md; planificacion/evidencias/G4-cursor-pilot-blocked-2026-11-12.json

## Goal de cierre — bundle task-suite lib nativo, 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: `tsc -b` + tsdown de `@deepseek-ai/dsh-alaira-task-suite`; `openSession` compilado cae a NativeEvaluationSession
verification: compiled-evaluator-smoke pass; compiled-native-workspace files pass/fail + git 1.0.0/1.0.1 pass; live host usa lib
remaining local: B8 process/network/admin fail-closed
remaining blocked: modelo instrucción unpaid; GPU Nemotron; Codex; Tailscale; TB2/SWE; C0 científico
evidence: planificacion/evidencias/G4-compiled-native-workspace-2026-11-12.md; planificacion/evidencias/G4-compiled-native-workspace-2026-11-12.json

## Goal de cierre — files/git workspace nativo sin Docker, 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: `openSession` cae a `NativeEvaluationSession` si Docker inspect falla; GitSnapshotter fail-closed sin git.exe; no ACL OS
verification: vitest native-workspace 3/3 (+1 skip git-missing); live fixture files pass/fail + git 1.0.0/1.0.1 pass; no es C0 PASS
remaining local: B8 process/network/admin fail-closed
remaining blocked: C0 científico (ctx stories260K / sin modelo instrucción); unpaid key; GPU Nemotron; Codex; Tailscale; TB2/SWE
evidence: planificacion/evidencias/G4-native-workspace-without-docker-2026-11-12.md; planificacion/evidencias/G4-native-workspace-without-docker-2026-11-12.json

## Goal de cierre — C0 CPU tiny stories260K FAIL, 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: llama-server CPU propio :18123 ngl=0 con stories260K; C0 piloto 6 tareas; Nemotron/GPU no cargados; ollama no arrancado
verification: C0 FAIL 0/6 (workspace unsupported + ctx 256); C1–C6 no corridos; clave unpaid ausente; `pairedStats` null
remaining local: B8 process/network/admin fail-closed
remaining blocked: modelo instrucción unpaid usable; OpenRouter/Zen; GPU Nemotron (usuario paró); Codex; Tailscale; TB2/SWE
evidence: planificacion/evidencias/G4-cpu-tiny-c0-2026-11-12.md; planificacion/evidencias/G4-cpu-tiny-c0-2026-11-12.json

## Goal de cierre — pipeline fixture ledger→export→análisis (no científico), 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: campaña fixture en home temporal escribe reject+accept+marca; `exportLineageJsonl` = HTTP export; análisis McNemar/Holm/bootstrap **sintético** etiquetado
verification: vitest protocol + pipeline-export 2/2; JSONL sin held-out/secretos; preregistro `pairedStats` sigue null; clave unpaid ausente
remaining local: B8 process/network/admin fail-closed
remaining blocked: unpaid key; GPU; Codex; Tailscale; TB2/SWE; **ejecución** C0–C7
evidence: planificacion/evidencias/G4-pipeline-export-analysis-2026-11-12.md; planificacion/evidencias/G4-pipeline-export-analysis-2026-11-12.json

## Goal de cierre — runner ligado al preregistro (dry-run), 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: `g4-prereg-bind.mjs` + live/campaign-host leen JSON 2026-11-12; GPU entry unused; dry-run sin modelo
verification: dry-run exit 0; catalogHash disco = JSON `b2d7e120…`; digest `c62bfd88…`; vitest protocol 1/1; clave unpaid ausente
remaining local: B8 process/network/admin fail-closed
remaining blocked: unpaid key; GPU; Codex; Tailscale; TB2/SWE; **ejecución** C0–C7
evidence: planificacion/evidencias/G4-prereg-runner-bound-2026-11-12.md; planificacion/evidencias/G4-prereg-dry-run-2026-11-12.json

## Goal de cierre — catálogo confirmatorio Alaira-owned (diseño), 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: 16 tareas propias con instructions; n=8/4/4; TB2/SWE no copiados; no dummy padding; digest confirmatorio `c2e87b67…`; piloto `c62bfd88…` intacto
verification: loadTaskCatalog 16; splitsHash `bfe49b62…`; paper 120/60/40 sigue BLOCKED (`455366bb…`)
remaining local: B8 process/network/admin fail-closed
remaining blocked: Codex; unpaid key; GPU; Tailscale; TB2/SWE licensed; **ejecución** C0–C7
evidence: planificacion/evidencias/G4-confirmatory-catalog-2026-11-12.md; planificacion/evidencias/G4-preregistration-2026-11-12.json

## Goal de cierre — preregistro científico C0–C7 (diseño, no resultados), 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: manifiesto piloto 6 tareas + digest; confirmatorio n=120/60/40 no ejecutable; C0–C7 flags protocol; 3 semillas proposer nombradas; familias Nemotron + OpenRouter :free
verification: catalog.hash `b2d7e120…`; splitsHash `a1aa6b5c…`; digest piloto `c62bfd88…`; pairedStats null; sin clave unpaid; sin GPU
remaining local: B8 process/network/admin fail-closed
remaining blocked: Codex quota; OpenRouter/Zen key; GPU; Tailscale; **ejecución** C0–C7 + TB2/SWE
evidence: planificacion/evidencias/G4-preregistration-2026-11-12.md; planificacion/evidencias/G4-preregistration-2026-11-12.json

## Goal de cierre — R2 reject por deny de política observado, 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: deny auditado en evaluador (tool no despachado, `isError`); host fixture `admin_shell` no declarado; gate sin C4 rechaza solo R2; puntero sin marca
verification: host-start R2 pass; model-evaluation 27; tsc -b; oxlint
remaining local: B8 process/network/admin fail-closed (OS/Progent)
remaining blocked: Codex quota; OpenRouter/Zen key; GPU; Tailscale; C0–C7 + 3 seeds + local/API
evidence: planificacion/evidencias/R2-reject-policy-deny-2026-11-12.md

## Goal de cierre — B6 accept/reject sin C4, 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: `startSelfImprovingCampaignFromHost` sin gateAblation; accept barato; reject R3 caro; reject R1 regresivo
verification: host-start.spec.ts 8/8; tsc -b; oxlint
remaining local: B8 process/network/admin fail-closed
remaining blocked: Codex quota; OpenRouter/Zen key; GPU; Tailscale; C0–C7 + 3 seeds + local/API
evidence: planificacion/evidencias/B6-accept-reject-sin-C4-2026-11-12.md

## Goal de cierre — minero P2 (diagnósticos de referencia), 2026-11-12

status: in_progress; G1–G4 **OPEN**; overall **in_progress**; sin commit/push.
implementation: `classifyHeldInFailureTrace` + `REFERENCE_HELD_IN_FAILURES`; prompts distintos si cambia la causa; denegación held-out/sealed
verification: vitest proposer 7; tsc -b; oxlint; bundle 29,30 kB
remaining local: B8 OS fail-closed (no este slice)
remaining blocked: Codex quota; OpenRouter/Zen key; GPU; Tailscale; C0–C7 + 3 seeds + local/API
evidence: planificacion/evidencias/Miner-P2-diagnosticos-2026-11-12.md

## Reconciliación — Nivel B/C vs árbol, 2026-11-12

status: **in_progress**; G1–G4 **OPEN**; overall **not complete**; sin commit/push; sin % inventado.
owner: mismo goal ALAIRA-HARNESS (harness.pdf + reporte 11-nov)
implementation: cadena local fixture conectada; process/network/admin fail-closed; no campañas live este corte
verification: ver tabla en planificacion/evidencias/Reconciliacion-goal-2026-11-12.md
remaining local: P2 minero cubierto con alcance honesto; residual B8: configuración de imagen aislada en el host; I1 raíz externa/no-edición; I2 proceso separado y pruebas de acceso directo a D_ho/D_sl (la proyección held-in del proponente está cubierta); I3 ataques fuera del efecto de tools
remaining blocked: Codex quota; OpenRouter/Zen key; GPU/Nemotron; Tailscale; C0–C7 + 3 seeds + local/API families
evidence: planificacion/evidencias/Reconciliacion-goal-2026-11-12.md

Nivel B: B1/B4/B5/B6-fixture-sin-C4+R2/B7/B9/B10 proven-fixture; B2 blocked (GPU/Codex); B3/B11 incomplete; B8 tiene prueba Docker e I3 tool-denial de fixture, y proyección del proponente limitada a held-in. Siguen pendientes configuración del host, I1 raíz externa, I2 aislamiento de proceso/accesos directos y los ataques restantes de I3.
Nivel C: todo incomplete o blocked; pairedStats null; no paper validation.
P1 11-nov (hook, overlay, aislamiento, R5 precalculado): **ya no describen** `host-start.ts` / `campaign-evaluator.ts`.
El bloque «Goal Maestro» más abajo conserva `remaining_to_100_percent` histórico: **no usar**; WP4.3/protocolo y build:check ya tienen recibos, las puertas no.

## Goal de cierre — G4 C0/C1/C2/C6 BLOCKED (sin clave unpaid) + UI aislada, 2026-11-12

status: in_progress; **G4 OPEN**; G1–G3 abiertas; sin commit ni push.
implementation: no se inyectó secreto; no se ejecutó g4-openrouter-live; probe HTTP/browser en home `alaira-campaign-ui-home-*`
verification: G4-c0c1c2c6-blocked-2026-11-12.json BLOCKED; vitest campaign-http-isolated 5/5; browser status/start/panel 200 stub
remaining MVP: process/network/admin; G1; reintento Codex si hay cuota
remaining científico: C0/C1/C2/C6 live unpaid; C3/C4/C5/C7; 3 semillas proposer; familias local+API; G3; paper
evidence: planificacion/evidencias/G4-c0c1c2c6-blocked-no-unpaid-key-2026-11-12.md; planificacion/evidencias/Campaign-ui-isolated-home-http-2026-11-12.md

## Goal de cierre — Codex live 0/6 (cuota) + UI de campaña, 2026-11-12

status: in_progress; **G2 OPEN**; G1–G4 abiertas; sin commit ni push.
implementation: suite live 6 tareas sin skip 1.0.0; GET/POST campaign status/start; botón Plugins; 404/409 fail-closed
verification: G2-codex-live.json passed:false 0/6 usage limit; vitest 13; tsc -b; oxlint; bundles 71,28 / 5,91 / 14,76 kB
remaining MVP: reintento Codex cuando haya cuota; process/network/admin; G1
remaining científico: baseline GPU/Nemotron; C0–C7; G3; G4 vs paper
evidence: planificacion/evidencias/G2-codex-live-usage-limit-2026-11-12.md; planificacion/evidencias/Campaign-ui-start-status-2026-11-12.md; planificacion/evidencias/G2-codex-live.json

## Goal de cierre — fixture git-snapshot honesto (G2 OPEN), 2026-11-12

status: in_progress; **G2 OPEN**; G1–G4 abiertas; sin commit ni push.
implementation: 1.0.0 = `??` untracked add + prompt público; 1.0.1 = ` M` tracked modify + prompt público; runner live ya no salta 1.0.0
verification: git-snapshot-fixture + catalog + snapshotter; 16/16 con Git nativo known-good/fail; tsc/oxlint/bundle
remaining MVP: live Codex 6/6; UI campaña; process/network/admin; G1
remaining científico: baseline GPU/Nemotron; C0–C7; G3; G4 vs paper
evidence: planificacion/evidencias/G2-git-snapshot-fixture-honesto-2026-11-12.md

## Goal de cierre — workspace-write en sesión de archivos, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.
implementation: `prepareUserlandWrites`; overlay callable `workspace-write`; texto omite el tool; escapes deny sin writeFile
verification: 38 pruebas overlay+evaluator+host-start (2 omitidas Docker); tsc -b tres paquetes; oxlint; bundles
remaining MVP: process/network/admin; OS Progent; UI campaña; G1/G2 git-snapshot live
remaining científico: C0–C7; G3 GPU e2e; G4 vs paper
evidence: planificacion/evidencias/Workspace-write-sesion-archivos-2026-11-12.md

## Goal de cierre — tools userland invocables (read-only), 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.
implementation: overlay `callableTools`; `ModelTaskEvaluator.evaluate(..., { userlandTools })`; handler hijo en snapshot; process/network/admin/workspace-write fuera de lista
verification: 37 pruebas overlay+evaluator+host-start (2 omitidas Docker); tsc -b tres paquetes; oxlint; bundles
remaining MVP: mediar workspace-write en sesión de archivos; OS confinement Progent; UI campaña; G1/G2
remaining científico: C0–C7; G3 GPU e2e; G4 vs paper
evidence: planificacion/evidencias/Tools-modelo-invocables-2026-11-12.md

## Goal de cierre — linaje Web y export JSONL, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.
implementation: GET `/api/alaira/self-improving/lineage/export` JSONL sanitizado; panel 404 si disabled; enlace Plugins same-origin
verification: 10 pruebas lineage-panel + card; tsc -b de tres paquetes; oxlint; bundles
remaining: tools userland invocables por el modelo; C0–C7; G1–G4
evidence: planificacion/evidencias/Lineage-export-web-2026-11-12.md

## Goal de cierre — build:check agregado host+client, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.
implementation: declaraciones host/client emitidas; tipos Alaira del grafo agregado (ProposerSession, EvaluationWorkspaceSession, tests)
verification: `pnpm run build:check` EXIT 0; client 45,88 s; host 197,05 s; log `.runtime/goal-build-check-2026-11-12.log`
remaining: tools userland invocables por el modelo; C0–C7; G1–G4
evidence: planificacion/evidencias/Build-check-agregado-2026-11-12.md

## Goal de cierre — overlays no-prompt en evaluación, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.
implementation: `openIsolatedEvaluationOverlays` en el snapshot; skills al sistema; tools solo preflight; guards pre-step; verifiers sin particiones
verification: tsc -b userland y self-improving; 10 pruebas overlay+host-start
remaining: tools invocables por el modelo, UI/export de campaña, C0–C7
evidence: planificacion/evidencias/Overlays-no-prompt-evaluacion-2026-11-12.md

## Goal de cierre — linaje UI hook y filtro sealed, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.
implementation: panel de linaje conserva razones sealed `dsl-checkpoint-regression`; inject cliente usa SnapshotStore `lineagePanel`
verification: tsc -b de self-improving y ui-settings-self-improving-lineage; 6 pruebas; oxlint y bundles focalizados
remaining: skills/tools/guards/verifiers en evaluación (parcial: overlays no-prompt), UI/export de campaña, C0–C7; el objetivo maestro no se reduce
evidence: planificacion/evidencias/Lineage-ui-hook-filtro-2026-11-12.md

## Goal Maestro Consolidado — Cierre Integral con Sustento Científico, 2026-11-11

status: in_progress
owner: manager autónomo + workers Composer 2.5
foundation_papers:
  - ALAIRA-HARNESS design draft (harness.pdf, 2026-11-03)
  - Self-Harness (Zhang et al., arXiv:2606.09498): minería (c,q,m), regla R1 y perfiles específicos por modelo
  - Meta-Harness (Lee et al., arXiv:2603.28052): proponente externo intercambiable sobre filesystem (C5)
  - Agentic Harness Engineering / AHE (Lin et al., arXiv:2604.25850): componentes como archivos reversibles + contrato falsable a_j
  - ModularRSI (Wu et al., arXiv:2609.14857) & MESH-Harness (arXiv:2610.05300): evolución por módulo + integración MERGE revalidada
  - VERSE (Wang et al., arXiv:2610.02616): verificación ejecutable previa a promoción (preflight de tools + verifier hijo)
  - Harmony Harness (Yu et al., arXiv:2610.15150) & RHI (Lee et al., arXiv:2607.15524): seguridad dura independiente (R2) + techo de costo (R3) + parada tau_par
  - Skill Adaptation (arXiv:2610.33024): no-transferencia ciega a modelos pequeños -> ModelHarnessProfileStore por (driverId, modelId, digest)
  - Self-Evolving Agent Harness (Wei et al., arXiv:2610.18813), Reliable Self-Evolution (Cai et al., arXiv:2609.08175) & Reusable Holdout (Dwork et al., 2015): partición sellada Dsl con presupuesto n_sl
  - Progent (Shi et al., arXiv:2504.11703) & Miller (arXiv:2411.00640): confinamiento monotónico de tools + análisis pareado (bootstrap CI, McNemar exacto, Holm)
completed_waves_3_4_code:
  - WP3.1–WP3.8 + WP4.1 + WP4.2 implementados, auditados línea por línea y endurecidos (WeakSet en HostMarkCredential, retainWorktree + preflight real, ablaciones C1/C4 exactas, revisiones reales de perfil, panel de linaje sanitizado): 10 suites / 22 tests focalizados en verde
remaining_to_100_percent:
  - WP4.3: paquete `@deepseek-ai/dsh-alaira-protocol` (condiciones C0–C7, inflación I, eficiencia eta, transferencia, McNemar, bootstrap CI, Holm)
  - WP4.4: grafo limpio `tsc -b` y `tsdown` en todos los paquetes `alaira/*` (`tsconfig.base.json` paths, `tsconfig.host.json` references, paridad en `.dsh-home` con `enabled: false`, lectura real de parches del worktree en `host-start.ts`)
  - Puerta G2: fixture git-snapshot 1.0.0/1.0.1 honesto (evaluador, 2026-11-12); **sigue OPEN** — re-ejecutar suite live de Codex (6/6 o fail documentado) + `.runtime/g2-baseline-profile.mjs` ($r=2$ Nemotron/RTX 2050 cuando VRAM libre)
  - Puerta G3 + G4: corrida reproducible de extremo a extremo del protocolo C0 / C1 / C2 / C6 con checkpoint Dsl, rollback por marca, exportación JSONL del ledger y actualización canónica de `TASK-PLAN.md`
constraints: sin push; telemetría off; RC sobre Tailscale diferido; DeepSeek oficial excluido; sesiones/pesos del usuario intactos; `alaira.selfImproving.enabled = false` por defecto

## WP2.7 — Evaluación de archivos en memoria, 2026-11-07

status: in_progress
owner: root, ejecución directa, reanudada a las 05:03 tras espera autorizada
commit: e1977159d6; hooks normales aprobados; sin push
implementation: read_file/write_file sobre fixtures y outputs en memoria, sin filesystem host ni procesos; límites y rutas validados antes del commit auditado; verifier solo inspecciona escrituras reales
verification: el proceso interrumpido terminó 22/22 casos, sin omitidas; no se duplicó. Tipos y lint finales EXIT=0, bundle 60,23 kB e import compilado aprobados; pruebas de archivos usan modelo fixture, no baseline nativa
remaining: captura Git real, baseline agregada/reproducible, integración/UI y demás WPs; G1 original/G2–G4 abiertas
scope: sin GPU nueva ni cambios en homes/pesos/sesiones; RC aplazado, DeepSeek oficial excluido; telemetría/envíos off
evidence: planificacion/evidencias/WP2.7-archivos-2026-11-07.md

## WP2.7 / WP2.3 — Nemotron y herramienta nativos, 2026-11-07

status: in_progress
owner: root, ejecución directa
commit: biblioteca e426aa9d4a; helper e33d48a3c5; hooks normales aprobados; sin push
verification: segundo intento con Nemotron real/RTX2050 pasó modelo → herramienta Docker → modelo → verifier; seis registros de auditoría; Load 42555 ms, evaluación 5000 ms, VRAM 234→3099→234 MiB; contexto nativo 16384/salida 1024; Unload y rango vacío, host exit0
negative: primer intento omitió herramienta y se conserva fail; su respuesta textual correcta no se contó como tool calling
ownership: SQLite tras primer Unload free/epoch1/cero claims; prueba de un owner, sin certificar recuperación/multiproceso
remaining: baseline agregada/reproducible, archivos/Git y UI, demás WP2.3/WP2.7; baseline=false. No reabrir conversación/Load aceptados ni repetir este caso sin cambio justificado.
evidence: planificacion/evidencias/WP2.7-Nemotron-mediador-2026-11-07.md

## WP1.3 / WP2.7 — Mediador de evaluación aislada, 2026-11-07

status: in_progress
owner: root, ejecución directa
commit: e426aa9d4a; hooks normales aprobados; sin push
implementation: ModelTaskEvaluator conecta modelo prestado, herramienta aislada única, autoridad revocable, auditoría y cola CPU durable; no habilita sesiones generales ni herramientas host
verification: 19/19 casos focalizados, un contenedor nativo con modelo fixture; tipos y lint EXIT=0; bundle 56,80 kB y recorrido compilado con seis registros/cleanup confirmado aprobados; nativeModel=false, baseline=false
remaining: modelo real y baseline reproducible, tareas de archivos/Git, agregación/UI y demás WP2.3/WP2.7; G1 original/G2–G4 abiertas; QVAC apartado, RC aplazado, DeepSeek oficial excluido
evidence: planificacion/evidencias/WP2.7-mediador-aislado-2026-11-07.md

## Reconciliación del foco de las olas — 2026-11-07

status: in_progress
owner: root, ejecución directa; sin subagentes
review: HEAD 115128581d; revisión de fuentes y evidencias históricas, sin nuevas pruebas ni compilaciones
completed_local: auditoría operativa entregada el 4 de noviembre; runner CPU aislado y runs durables demostrados el día 5. No rehacer esos componentes.
remaining_security: conectar admisión efímera de evaluación y herramientas mediadas al executor aislado, con decisiones/resultados auditados y revocación/cancelación; hoy las sesiones generales siguen denegadas.
correction: specs 07/08 ya no dicen que toda auditoría/seguridad sea solo propuesta; el cierre remoto pendiente no invalida la entrega local.
qvac: WP2.2 aparcado; generación/cancelación/Unload nativos positivos pero cierre del perfil fallido; no PASS completo.
gates: G1 original y G2–G4 abiertas; RC aplazado, DeepSeek oficial excluido. No porcentajes nuevos ni cierre de puerta.
evidence: planificacion/evidencias/Reconciliacion-olas-2026-11-07.md

## WP2.1 / WP2.3 — Control Unload en error, 2026-11-07

status: in_progress
owner: root, ejecución directa
implementation: acción de limpieza visible en error soportado en chat y panel; usa controlador existente y mantiene canSend bloqueado
verification: 10 casos y 2 focalizados solapados aprobados; tipos, lint, pares y hooks normales aprobados; browser 355,43 kB y Node 1,05 kB compilados; visual pendiente
commit: 115128581d; sin push
remaining: revisión visual real del error, demás partes de WP2.1/WP2.3 y G2; sin restart del usuario

## WP2.3 — Reserva persistente llama.cpp, 2026-11-07

status: in_progress
owner: root, ejecución directa
implementation: SQLite/CAS antes de spawn GPU, epoch por admisión, claims por slot, cuarentena y liberación solo tras rango nativo vacío; sin expiry/takeover
verification: 23 casos focalizados, tipos del paquete, lint staged, guía/pares y hooks normales aprobados; bundle final 294,82 kB; perfil web cold temporal aprobado
commit: b4aecd2d86; sin push
remaining: Unload disponible en UI de error, otros motores, cola durable/prioridad entre procesos, reconciliación de crashes y evidencia GPU; WP2.3/G2 abiertas

## WP2.3 — Rango nativo obligatorio, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: requireOwnedRange en spawn; llama.cpp lo exige; fallback/SSH rechazan antes de crear objetivo
verification: 2 casos locales y 1 SSH aprobados; tipos de 4 paquetes, type-equiv, pares, guía, bundles, composición web y hooks normales aprobados; 2 casos de extracción recuperados tras presión de memoria
commit: f462bfd25c; sin push
remaining: reserva GPU durable/CAS/fencing/recuperación y otros motores; no cierra WP2.3/G2

## WP2.3 — Proceso llama.cpp administrado, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: lifecycle usa subprocess montado; Unload espera el mismo rango, retiene propiedad si no confirma vacío; credenciales ambientales excluidas por tombstones
verification: 21 casos focalizados, tipos host, lint staged, hooks normales y bundle 287,61 kB aprobados; composición web temporal aprobada
commit: 6ffb1504a5; sin push
remaining: acreditar rango nativo y reserva GPU durable/CAS/fencing/recuperación; WP2.3/G2 abiertas

## WP2.3 — Parada confirmada llama.cpp, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: conserva identidad del modelo ante timeout/error de stop; limpia listener y permite reintento
verification: 11 casos focalizados, tipos host, lint staged y hooks normales aprobados; bundle 287,95 kB generado; lint completo conserva incidencias fuera del cambio
commit: effeafac69; sin push
remaining: rango nativo y ownership GPU durable; WP2.3/G2 abiertas

## WP2.3 — Prioridad de cola local, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: prioridad user/background con aging, promoción de preparación pendiente y no preemption; integración en chats/registry/llama.cpp
commit: 32e2093e94; hooks normales aprobados; sin push
verification: grupos focalizados 25 y 24 aprobados (solapados), tipos host y bundle 287,80 kB; perfil web temporal y hooks aprobados; worktree limpio
remaining: ownership GPU durable, fencing/rango/descarga y recuperación; WP2.3/G2 abiertos; WP3.1 espera G2
evidence: [WP2.3-prioridad-cola-local-2026-11-06.md](evidencias/WP2.3-prioridad-cola-local-2026-11-06.md)


## WP2.6 — authenticate ACP opt-in, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: método opcional validado antes de spawn, anunciado por el servidor y enviado antes de session/new; sin selección automática ni login de producto
commit: d80aa9cd14; hooks normales aprobados; sin push
verification: 5 casos con fixtures de proceso, tipos host, lint, catálogo/pares y hooks aprobados; bundle final 20,52 kB aprobado; worktree limpio
remaining: conformance/versiones de productos, admisión y confinamiento OS; ninguna CLI o cuenta nueva habilitada; G2 abierta
evidence: [WP2.6-authenticate-optin-2026-11-06.md](evidencias/WP2.6-authenticate-optin-2026-11-06.md)


## WP2.5/2.6 — Versiones y negociación ACP, 2026-11-06

status: in_progress
owner: root, ejecución directa
commit: 2dd5e12c33; hooks normales aprobados; sin push
implementation: rechazo de protocolo ACP incompatible antes de session/new; guía de actualización; matriz distingue paquete/ejecutable/protocolo
verification: 3 casos con procesos de fixture, tipos host, lint, pares y guía aprobados; Codex --version reportó 0.153.4, sin certificar tareas/cuentas/OS; bundle final 19,19 kB aprobado; worktree limpio
remaining: authenticate para backends que lo exigen, admisión/confinamiento y conformance nativa por producto; WP2.5/WP2.6/G2 abiertos
evidence: [WP2.6-versiones-y-negociacion-2026-11-06.md](evidencias/WP2.6-versiones-y-negociacion-2026-11-06.md)


## WP2.5 — Wrapper de agente, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: RoutedAgentDriver usa startActivation, admisión host obligatoria y propiedad hasta limpieza confirmada; sin registro CLI automático
commit: 2e125d4d2f; hooks normales aprobados; sin push
verification: 7 casos sintéticos, tipos host/paquete, lint y pares aprobados; bundle final 11,23 kB aprobado; worktree limpio
remaining: admisión nativa cualificada, versiones/protocolos por proveedor y confinamiento real; WP2.5/WP2.6/G2 abiertos
evidence: [WP2.5-wrapper-agente-2026-11-06.md](evidencias/WP2.5-wrapper-agente-2026-11-06.md)


## WP2.5 — Consumidor Codex, 2026-11-06

status: in_progress
owner: root, ejecución directa
commit: c705f76cc3; hooks normales aprobados; sin push
implementation: maxProtocolFrameBytes opcional validado antes de spawn; fallos estrictos conectados al fatal/lifecycle existente; sin cambios de permiso nativo
verification: 4 casos seleccionados aprobados, 55 fuera de selección; tipos host, catálogos y bundles finales aprobados (Codex 32,21 kB); worktree limpio
remaining: wrapper común AgentDriver, versión/capacidades y confinamiento OS real; no certifica WP2.5/WP2.6/G2
evidence: [WP2.5-codex-consumidor-2026-11-06.md](evidencias/WP2.5-codex-consumidor-2026-11-06.md)


## WP2.5 — Framing compartido, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: modo opcional estricto/acotado en sdk-protocol existente, dialectos estándar/Codex, errores sin payload y cierre terminal
commit: ac48a92292; hooks normales aprobados; sin push
verification: 34 comprobaciones seleccionadas, tipos host/paquete, lint, bundle 12,78 kB y smoke del artefacto compilado aprobados; sin CLI real
remaining: wrapper AgentDriver, versión/capacidades, eventos/terminales y confinamiento; WP2.5/WP2.6/G2 abiertos
evidence: [WP2.5-framing-compartido-2026-11-06.md](evidencias/WP2.5-framing-compartido-2026-11-06.md)


## WP2.4 — Contexto acotado, 2026-11-05

status: in_progress
owner: root, ejecución directa
implementation: paquete opt-in context-policy; overlays cerrados con versión/hash, límites inmutables de deployment y metadatos del backend; salida en agent/request y admisión de entrada en llm/stream; sin editar core/agent-loop
commit: a4a58d7580; hooks normales aprobados; sin push
verification: 11 comprobaciones focalizadas, tipos host finales, lint, bundles y perfil web real con guardado/rechazo atómico/header/reinicio aprobados
evidence: [WP2.4-contexto-acotado-2026-11-05.md](evidencias/WP2.4-contexto-acotado-2026-11-05.md)
remaining: compaction/spill editables bajo cuotas/redacción reales, inyección rastreable y perfiles userland protegidos; esta entrega parcial no cierra WP2.4 ni G2

## WP2.2 — Contrato común local, 2026-11-05

status: needs_review
owner: root, ejecución directa
commit: 91e6bec1b5; hooks normales aprobados; sin push


implementation: cuatro motores publicados; bridge compartido por API/locales; cierre y validación de rol/versión; permisos y pipeline LLM existentes conservados
verification: 30 comprobaciones de contrato, 4 API seleccionadas, tipos host/bundles y perfil web real frío aprobados; no inferencia nativa nueva
remaining: validación live de Ollama/QVAC/LM Studio y UI de roles; G2 abierta
evidence: [WP2.2-registro-comun-2026-11-05.md](evidencias/WP2.2-registro-comun-2026-11-05.md)


## Checkpoint 2026-11-05 — Docker y comienzo de ola 2

Commit f97b72de02 (alaira/main). Backend aislado CPU implementado y observado en Docker Linux desde Windows. 60/60 comprobaciones, tipos host y bundle aprobados; recorrido real tarea → contenedor → verifier → SQLite/reapertura. WP2.3 parcial CPU y WP2.7 fase B iniciada. Sin cola/ownership GPU, baseline de modelo ni adaptadores CLI todavía. No habilitar sesiones/tools de evaluación generales por este resultado; RC continúa apagado y DeepSeek excluido. Ver [evidencia](evidencias/Ola1-Docker-Ola2-runs-2026-11-05.md).


## Alcance vigente — 4 de noviembre de 2026

El usuario aceptó manualmente el funcionamiento del modelo local tras conversar y descargar/cargar el modelo. Esta aceptación no añade mediciones nuevas de VRAM ni benchmarks. La validación del proveedor DeepSeek oficial queda excluida por instrucción expresa; se conserva su código y la atribución MIT. RC permanece aplazado y desactivado. Para la entrega de ola 1 sin RC, los únicos pendientes son seguridad de evaluaciones y operación de auditoría; no reabrir los recorridos locales ya aceptados. Esto no cierra las olas 2–4 ni la G1 original.


Actualizado: 3 de noviembre de 2026, Costa Rica. Sustituye las instrucciones históricas de manager/Luna y la prioridad anterior de Remote Control.

Completar todas las olas0–4 del WBS v2 de Alaira Harness mediante ejecución directa del agente principal, sin lanzar ni reactivar subagentes, Cursor, Composer u otros agentes externos. Trabajar autónomamente, sin preguntas rutinarias, preservando código y trabajo ajenos. Mantener TASK-PLAN.md como registro canónico de avance y evidencia.

## Prioridad de entrega

1. Conservar G0 y el contrato común/llama.cpp de WP1.1 ya acreditados; no reescribir motores, biblioteca, descargas, factory ni UI existentes.
2. Completar la entrega local y APIs: configuración utilizable, selección de modelo, respuesta, herramientas con permisos y aprobaciones, auditoría, cancelación y cierre. Validar OpenRouter real con las credenciales autorizadas y separar OpenCode; DeepSeek oficial queda fuera de la validación por instrucción del usuario. Un proveedor no acredita a otro.
3. Aplazar RC y sus dependencias remotas a etapas posteriores: mantener WP1.5 y el plugin opcional desactivados, sin dedicar ahora trabajo a Tailscale, UI remota o confinamiento remoto. El aplazamiento no elimina requisitos ni permite declarar la G1 original completa sin evidencia. Continuar paquetes independientes del resto del WBS sin saltar sus dependencias técnicas; documentar cualquier reordenación de integración.
4. Completar ola2: UI del contrato, QVAC/Ollama/LM Studio sobre el contrato común, runs durables y prioridad GPU del usuario, contexto userland, contrato CLI antes de adaptadores Claude Code/Codex/Cursor/OpenCode y batería determinista con aislamiento y baseline real reproducible. Mantener superficies RC diferidas y desactivadas.
5. Completar ola3: manifiesto editable/prohibido con enforcement antes de userland, overlays por modelo versionados con hash y reversión, prompts/skills/tools/guards versionados, marks emitidos solo por verifiers, ledger de experimentos y subagentes verificadores del producto sin autoridad de promoción. La prohibición de delegar el desarrollo no elimina esta funcionalidad del producto.
6. Completar ola4: evaluador fijo y splits held-in/held-out/sealed protegidos, regla deltaIn>=0 y deltaHO>=0 y max>0, puntero durable/rollback, proponente intercambiable aislado, bucle completo y panel de linaje. Flag desactivado por defecto. El proponente no modifica kernel, policy, evaluador, splits, regla, rollback ni ledger.
7. Retomar RC en etapas explícitas: conversación autenticada por sesión y revocación con quiescencia; herramientas con confinamiento y aprobación; validación real entre equipos en Tailscale, sin cuentas nuevas. Cerrar las puertas originales únicamente con todos sus criterios acreditados.

## Forma de trabajo y restricciones

- Entregar recorridos completos y visibles antes de nuevas abstracciones. Reutilizar servicios upstream; código mínimo, modular y mantenible. No presentar documentación, mocks o fixtures como funcionalidad completa.
- Agrupar cambios y comprobaciones relevantes. No repetir suites/GPU/builds aprobados sin un cambio o preocupación concreta. Ejecutar build:artifacts/build:check al cerrar las puertas pertinentes, con evidencia correspondiente al alcance real.
- Credenciales solo para servicios y pruebas autorizados; nunca en código, argumentos de procesos, Git, documentos, capturas o evidencias. Prompts cloud sintéticos, sin enviar código ni sesiones personales. No crear cuentas ni publicar remotos.
- Preservar sesiones, homes, pesos y licencias, incluida atribución MIT de DeepSeek Harness. Telemetría y envío de sesiones apagados. Sin nuevas descargas de pesos ni instalación automática de LM Studio.
- Usar la NVIDIA RTX2050 de4GB para el recorrido local; no fallback silencioso a GPU integrada. Respetar el lock GPU y no iniciar cargas innecesarias.
- Mantener checkpoints breves en planificacion/evidencias/, TASK-PLAN y RELEVO-AGENTES con cambios guardados, resultados, limitaciones y siguiente acción. No atribuir mediciones antiguas a configuraciones nuevas ni porcentajes exactos sin medición.
- Mantener el objetivo abierto hasta acreditar todos los entregables y G0–G4; una entrega local parcial o RC aplazado no equivale al objetivo completo.

## Estado comprobado al actualizar

Entrega actual: auditoría operativa ampliada y solicitudes a modelos registradas; commit 775ea3ee73 sobre 879513a9b7, hooks normales aprobados. 50/50 comprobaciones focalizadas, tipos host, lint, bundles y composición web sintética aprobados. Aplicación activa en 127.0.0.1:3080. El usuario aceptó el recorrido local; DeepSeek oficial excluido y RC aplazado. Evaluación de candidatos sin aislamiento OS sigue denegada, sin proveedor de admisión de producción. G1 original y G2–G4 continúan abiertas; no se ha ejecutado una baseline real. Ver evidencias/Cierre-local-seguridad-auditoria-2026-11-04.md.

El texto del objetivo en la tarjeta de Codex conserva instrucciones antiguas: las herramientas disponibles permiten consultar el goal y cambiar determinados estados, pero no editar su texto. El usuario reactivó la tarjeta tras su estado usageLimited anterior. Este archivo y la enmienda en TASK-PLAN reflejan la intención vigente sin falsear un reemplazo técnico del texto de la tarjeta.

## Hechos medidos — protocolo G4, 2026-11-11

C0 (sin bucle): recibo `planificacion/evidencias/G2-nemotron-baseline-2026-11-11.json` — por repetición 3 pass / 3 fail en 6 tareas, mismos artifact hashes en r=2, `usage` null en todas, no suite pass, G2 no cerrada. Preinscripción: `planificacion/evidencias/G4-preregistration-2026-11-11.json` (digest `eaf9c845a052216839aa07aaf71e9dcfeb5394cbdf487e99261bc3e7b8af62db`). Campaña C1/C2/C6 Nemotron: **BLOCKED** (`planificacion/evidencias/G4-campaign-2026-11-11.json`, hook `live-self-improving-campaign-llamacpp-temp-home`); sin GPU adicional; G2/G3/G4 abiertas.

**G4 OpenRouter (`:free`, sin GPU), 2026-11-11:** Código de campaña corregido (host único, strip/TS, smoke stream+tools, bundle `self-improving`). Corrida live **BLOCKED** por cuota diaria OpenRouter `:free` (`free-models-per-day`, reset UTC `2026-11-12T00:00:00Z`); preregistro JSON aún lista pare Ernie/Cohere de corrida fallida anterior — **no reutilizada** (sin fallback silencioso). Condiciones **sin PASS** hasta nueva ventana de cuota. Vitest `packages/alaira/*`: 231/231 passed; puerta G4 OpenRouter sigue abierta.

## Checkpoint 2026-11-12 — contexto del proposer

Se añadió al proposer la política de edición proyectada desde el manifiesto y se verificó que la propuesta recibe solo contexto held-in acotado, con política y fragmentos tratados según su función. Pruebas enfocadas: 7/7; host-start + integridad: 17 passed, 1 skip; ruta local compilada: 1 passed, 25 omitidos. Esto cierra parcialmente una brecha contextual, pero la causa todavía se clasifica con heurísticas. No se ha probado una campaña del host Web, inferencia nativa QVAC ni una mejora de calidad del modelo. Memoria histórica de candidatos, aislamiento del ciclo, baseline/campañas G2–G4, C0–C7 y validación científica siguen pendientes; el objetivo no se cierra.

## Checkpoint 2026-11-13 — R5 observado

La revisión actual corrigió una afirmación obsoleta del informe: R5 ya consume contadores por resultado del evaluador, no contadores precalculados. Los `unsupported` permanecen en el denominador; baseline incompleta detiene antes de proponer y candidato incompleto no se promueve. Seis pruebas enfocadas pasaron y los bundles protegidos coinciden con sus pins. Los errores lanzados conservan costo incompleto y fallan cerrados; falta clasificarlos explícitamente en el recibo y validar el recorrido live. No hay campaña de modelo ni mejora medible; G2–G4 siguen abiertas.

También se agregó `maxTokens` a la huella de plan normal y sealed: un cambio de presupuesto de salida ahora invalida la comparabilidad en ambas rutas. Se reconstruyó y pinneó `task-suite/lib/index.js` (`b54efb34074597ab68701498e4e6749323aafbeb1e192f7b0cec0099d97ed526`); las dos regresiones pasan, más 13 pruebas de identidad/costo e integridad 3/3. El costo no cambia a milisegundos cuando falta usage; se marca incompleto. Sigue pendiente comprobar el digest real de pesos/configuración del motor, porque la identidad actual solo observa provider/model solicitado y metadata del driver.

El wiring directo del proposer y los overlays también pasó 3 pruebas en Loader/host: provider fijo en evaluación+propuesta, candidatos A/B independientes, promoción del perfil ganador y efecto de skill overlay aislado. Es cobertura con driver fixture; no es inferencia nativa ni una campaña abierta desde la UI. El paso de producto live sigue pendiente.

## Checkpoint 2026-11-13 — identidad nativa de modelo

El readback opcional de identidad quedó conectado a campañas normales y sealed. llama.cpp/QVAC verifican los GGUF y reportan SHA-256 (digest compuesto para shards); Ollama reporta digest de manifiesto, versión y dispositivo. LM Studio queda identificado como `provider-reported`, y drivers sin readback como `requested-only`. La identidad entra en `modelDigest` y se vuelve a comprobar antes/después de cada repetición; drift detiene la evaluación. Recibos sealed antiguos se leen como `requested-only`, sin inventar identidad retrospectiva. Typecheck focal y rebuild pasaron; **57/57 pruebas en cinco suites**. No se validaron motores live, no se ejecutó una campaña ni se midió mejora. Siguen pendientes el readback live, identidad verificable de LM Studio/APIs, recibo explícito de interrupción R5 y G1–G4.

## Checkpoint 2026-11-13 — recibo durable de interrupción R5

Una excepción de `CampaignEvaluator` ahora deja partición, repetición, conteos acumulados y digests de comparación en `CampaignEvaluationError`; el host liquida costo y error en un solo paso durable, sin texto del proveedor/tarea. Al reabrir SQLite con el mismo `campaignId`, la campaña se detiene sin volver a correr la evaluación. Typecheck y bundles focales pasaron; `partitions-campaign.spec.ts` + `self-improving.spec.ts` **31/31**, integridad de pins **3/3**. Es evidencia con fixtures. Falta validarlo desde configuración normal con engine/modelo local real; hooks genéricos fuera del evaluador no incluyen conteos parciales. No hay campaña ni mejora medida; G1–G4 y C0–C7 siguen abiertas.

## Checkpoint 2026-11-13 — recibo de fallo sealed y disponibilidad local

Los checkpoints sealed ahora guardan y permiten leer un recibo de fallo parcial con costo, comparison digests, outcomes/conteos y repetición interrumpida. El parser lo valida sin convertirlo en un resultado de gate; la reserva sigue consumida. Typecheck, bundles/pins y verificaciones: particiones 13/13 (incluye cierre/reapertura del SQLite sealed), recibos sealed 13/13, integridad 3/3. La suite del loop R5 reabrió SQLite y confirmó que no replayea la campaña (31/31 con la suite de particiones de ese corte).

No se pudo ejecutar la baseline live local: el models root configurado está vacío; el root predeterminado contiene solo un `.part` incompleto; no había engine/servidor de inferencia activo. No se inició una carga, no se descargaron ni borraron modelos. Evidencia con timestamp y alcance en `planificacion/evidencias/Recibo-fallo-sealed-runtime-local-2026-11-13.md`. El goal permanece abierto; la siguiente condición real para correr local es un GGUF completo ya existente registrado junto con un engine operativo, antes de G2–G4/C0–C7.



