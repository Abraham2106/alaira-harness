# TASK-PLAN — Alaira Harness

## Activación del goal RSI híbrido, 2026-11-15

status: goal [GOAL-RSI-HIBRIDO-2026-11-15.md](GOAL-RSI-HIBRIDO-2026-11-15.md) activo; H0 en curso.
implementation: decisión registrada en [ADR-D3](decisiones/ADR-D3.md); `GOAL-VIGENTE.md` apunta al nuevo objetivo y conserva el anterior como historial.
verification: `build:artifacts` 8/8; `packages/alaira` 356 passed, 14 skipped; `build:check` host PASS, client 1 error TS2883 en test sin cambios respecto a upstream.
remaining: commit de las fuentes del ciclo en una rama; resolver TS2883 (layout de `node_modules`); luego H1–H6. Detalle en la sección Estado del goal.

## Seguimiento directo — recibo parcial de fallo sealed y runtime local, 2026-11-13

status: recibo de fallo implementado y fixture-verified; ejecución live pendiente por ausencia de GGUF completo en la raíz configurada.
implementation: `SealedCheckpointRunner.readFailureReceipt` devuelve digests, costo, conteos y outcomes parciales validados; el recibo no sirve como resultado de gate y no libera presupuesto. Una repetición interrumpida se guarda sin prompt/tarea/error textual, y el checkpoint no se puede replayear.
verification: typecheck task-suite/self-improving/harness-profile; bundles/pins; `partitions-campaign.spec.ts` 13/13, incluyendo cierre/reapertura del SQLite sealed; `sealed-receipt.spec.ts` 13/13; `kernel-integrity-defaults.spec.ts` 3/3. Suites tras el cierre R5: `partitions-campaign.spec.ts` + `self-improving.spec.ts` 31/31.
remaining: registrar un GGUF completo ya existente y comprobar que un engine local funcional está disponible; ejecutar baseline/campaña por configuración estándar. La raíz configurada está vacía y no se permite descargar pesos en esta pasada; el archivo `.part` queda intacto.
evidence: `planificacion/evidencias/Recibo-fallo-sealed-runtime-local-2026-11-13.md`.

## Seguimiento directo — recibo durable de interrupción R5, 2026-11-13

status: código implementado y verificado con fixtures; campaña live pendiente.
implementation: `CampaignEvaluationError` conserva partición/repetición, contadores acumulados y digests comparables sin IDs ni cuerpos de tarea. El loop registra costo y código estable en una sola fila `evaluation_interrupted`; el mismo `campaignId` se detiene al reabrir y no replayea una evaluación sin resultado.
verification: `tsc -b` focal de task-suite/self-improving/harness-profile; bundles reconstruidos y pins actualizados; `partitions-campaign.spec.ts` + `self-improving.spec.ts` 31/31; `kernel-integrity-defaults.spec.ts` 3/3. La regresión cierra y reabre SQLite antes de comprobar que el hook no vuelve a invocarse.
remaining: validar en host/backend live. Una excepción genérica fuera de `CampaignEvaluator` conserva código/etapa y costo desconocido, pero no conteos por repetición. No demuestra baseline/campaña ni mejora.
evidence: `planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md`, seguimiento R5, 2026-11-13.

## Seguimiento directo — identidad nativa de modelo, 2026-11-13

status: readback conectado y verificado con fixtures; comprobación live pendiente.
implementation: llama.cpp/QVAC fijan SHA-256 de GGUF (manifiesto ordenado para shards); Ollama fija digest del manifiesto, versión y dispositivo. LM Studio queda como `provider-reported`; drivers sin readback, `requested-only`. Campañas y sealed incluyen identidad en `modelDigest` y fallan con `BACKEND_DRIFT` si cambia durante una repetición. Recibos sealed históricos sin identidad se mantienen legibles como `requested-only`.
verification: typecheck focal; bundles task-suite y kernel-contracts reconstruidos y pins verificados; 57/57 pruebas en cinco suites, incluyendo ruta de modelo, comparabilidad/drift, recibos sealed y compatibilidad histórica.
remaining: comprobar engines live; obtener identidad exacta de pesos para LM Studio/APIs o dejar la limitación declarada; terminar recibo de interrupción R5 y recorrido live; no hay campaña ni mejora científica medida.
evidence: `planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md`, sección de identidad nativa, 2026-11-13.

## Seguimiento directo — contexto seguro del proposer, 2026-11-12

status: parcial; objetivo de cierre G1–G4 sigue abierto; sin commit/push.
implementation: `ProposerDriverContext` incluye política proyectada desde el manifiesto (ID/digest, rutas editables, nombres del loadout fijo y presupuestos); prompt por defecto recibe evidencia held-in acotada y trata fragmentos como datos no confiables. No se exponen raíces de integridad ni archivos kernel protegidos en la política.
verification: pruebas proposer/model-json 7/7; host-start + kernel-integrity 17 passed, 1 skip; Loader CLI compilado 1 passed, 25 omitidos; `tsc -b` y `tsdown` de proposer/self-improving/harness-profile exitosos; pin del bundle proposer actualizado. Sin inferencia nativa ni campaña.
remaining: evidencias conductuales de causas conocidas, memoria histórica segura de candidatos, aislamiento OS del proposer/evaluator, campaña comparable y medición científica. Prioridad 5 parcialmente avanzada; no cerrar G2–G4.
evidence: `planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md`, addendum 2026-11-12.

## Seguimiento directo — resultados R5 observados, 2026-11-13

status: código implementado y verificado con fixtures; validación live pendiente.
implementation: el evaluador cuenta ejecuciones planificadas desde resultados reales; `unsupported` queda incompleto. El loop detiene una baseline incompleta y el gate rechaza candidatos/merges incompletos. Los errores lanzados registran costo conocido/desconocido y fallan cerrados.
verification: 6 pruebas focalizadas pasaron en `task-suite`, `self-improving` y `gate`; `task-suite/lib/index.js`, `gate/lib/index.js` y `self-improving/lib/index.js` coinciden con pins de integridad.
remaining: probar el recibo R5 ya implementado con host/backend live; las excepciones de hooks genéricos no llevan progreso por repetición. Esto no sustituye campaña científica.
evidence: `planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md`, sección P1 R5, 2026-11-13.

## Seguimiento directo — comparabilidad del plan, 2026-11-13

status: comparabilidad del plan implementada; la identidad nativa se añadió en el seguimiento posterior de 2026-11-13.
implementation: `planDigest` ahora incorpora `maxTokens`; R1 compara huellas del plan/modelo/evaluador, versión/fingerprint del driver y hashes held-in/held-out/sealed. `ModelTokenMeter` se mantiene en tokens y exige usage completo para permitir R3.
verification: regresiones de `maxTokens` en evaluación ordinaria y sealed 2/2; 13 pruebas de identidad/costo; `task-suite` typecheck y bundle; digest SHA-256 `b54efb34074597ab68701498e4e6749323aafbeb1e192f7b0cec0099d97ed526`; `kernel-integrity-defaults` 3/3.
remaining: validar el readback conectado con engines live; resolver la identidad no exacta de LM Studio/APIs y ejecutar una campaña real cuando gates, cuotas y configuración lo permitan.
evidence: `planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md`, addendum de comparabilidad, 2026-11-13.

## Verificación directa — proposer y overlays del host, 2026-11-13

status: wiring de código demostrado con drivers fixture; recorrido nativo/producto pendiente.
implementation: la composición directa configurada pasa el driver y `createDefaultModelProposerHook`; evaluación de baseline/candidatos usa `withProfileRequest` y snapshots nuevos desde el mismo digest base. Falta configuración de UI, el flag Web sigue apagado por defecto.
verification: 3 pruebas pasaron: Loader compilado conserva el provider local durante evaluación/propuesta; el candidato B no hereda A y solo promoción cambia el perfil; el overlay de skill modifica la evaluación sin contaminar el árbol de autoría.
remaining: ejecutar desde configuración/UI de producto con backend nativo, y probar aislamiento adversarial/rechazo/crash/rollback y mejora estadística.
evidence: `apps/cli/tests/alaira-self-improving.spec.ts`; `packages/alaira/self-improving/tests/host-start.spec.ts`; addendum del reporte, 2026-11-13.

## Goal de cierre — B8 userland aislado en Docker (prueba fixture), 2026-11-12

status: in_progress; G1–G4 **OPEN**; sin commit/push.

Preflight, tools, guards y verifiers se despachan solo por `UserlandIsolatedExecutor` y `DockerEvaluationRunner`; no hay fallback a proceso host. Se leen solo artefactos del profile verificados por SHA-256 y se ejecutan en contenedores desechables sin red ni mounts del host, con raíz read-only, límites de recursos y tmpfs para `/work` y `/tmp`. Node Permission Model añade defensa en profundidad. `process`, `network` y `admin` se rechazan antes del test. El bundle Web acepta `ALAIRA_EVAL_DOCKER` + `ALAIRA_EVAL_IMAGE`, pero mantiene self-improving desactivado por defecto. El launcher local fija el root de integridad, compara 12 artefactos compilados antes de dispatch y solo configura Docker si encuentra la imagen local fijada por digest; no descarga imágenes.

`CampaignEvaluator.toProposerView` y las proyecciones host/loop entregan solo métricas y trazas held-in, validando la pertenencia de cada traza; el guard rechaza held-out/sealed, hashes de partición y semillas en el payload del proponente.

Verificación: tras detectar que el bundle runtime `userland/lib/index.js` aún usaba un preflight heredado en el host, se reconstruyó desde TypeScript (54.99 kB) y se actualizó su pin SHA-256; la integración Docker importa ese bundle compilado y pasó 1/1 (preflight, guard, verifier, tool; 4 recibos hash-only con cleanup), con una base SQLite válida del paquete `ExperimentLedger`: el contenedor no leyó ni alteró el hash/tip host. `kernel-integrity-defaults` + `host-start`: 11 passed, 1 skip (el caso Docker de host-start sin seam configurado); suites userland-executable-surfaces + evaluation-overlays 11/11; host-start Docker anterior 9/9; self-improving 18/18; suite completa `apps/cli/tests/alaira-self-improving.spec.ts` 25/25 (484.68 s, sin inferencia/servicios externos); pins 3/3 y Loader I1 2/2; suite enfocada de integridad/particiones/proposer/self-improving 33/33; `tsc -b` + `tsdown` EXIT 0; pares de traducción 2/2. Imagen previamente verificada `node:24.22.1-alpine3.23`, ID local `sha256:d2815da25ecf999b4562d2b66e96ebc1fb0e1ceb037d97fa265f9c6c3f489875`. [Evidencia y límites](evidencias/B8-preflight-fail-closed-2026-11-12.md).

**Restante local:** el CLI compilado anunció ready en 3082 con home aislado; sandbox bloqueó la petición loopback y el intento elevado expiró, así que la UI autenticada sigue sin verificar. Vite 3081 tuvo advertencia de chunk grande; el listener previo en 3080 (`EADDRINUSE`) no se tocó. Obtener raíz externa y probar no edición fuera de Σ (I1); completar aislamiento proposer/evaluator y ataques contra almacenes reales D_ho/D_sl (I2; proyección y lecturas de decoys host están probadas); probar escrituras fuera de Σ, ledger activo del home de producto y bypass CLI con auditoría (I3). El probe Docker denegó escritura de Node a `/work` y dejó intactos hash y tip de un ledger host `ExperimentLedger` fixture; no hubo inferencia ni campaña científica.

## Goal de cierre — G4 cursor-agent piloto BLOCKED, 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

`cursor-agent` está instalado pero **no usable unpaid**: `status` JSON unauthenticated; `about` dice Pro; smoke print pide login/CURSOR_API_KEY. No se lanzó C0/C1/C2/C6. files/git nativos no se ejercieron en esta slice. Recibo negativo válido. [Evidencia](evidencias/G4-cursor-pilot-blocked-2026-11-12.md).

**Restante:** modelo instrucción unpaid o GPU; TB2/SWE; B8 fail-closed.

## Goal de cierre — bundle task-suite lib nativo, 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

Rebuild de `@deepseek-ai/dsh-alaira-task-suite`: `lib/index.js` 111750 B (antes 109922). Probes compilados (import del paquete, no src) confirman files/git sin Docker. El host G4/C0 carga ese lib, así que files/git ya no fallan por workspace. **No** es C0 PASS. [Evidencia](evidencias/G4-compiled-native-workspace-2026-11-12.md).

**Restante:** modelo instrucción unpaid o GPU; TB2/SWE; B8 fail-closed.

## Goal de cierre — files/git workspace nativo sin Docker, 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

El bloqueo era Docker `image inspect` en `openSession`, no el verificador. Sin imagen, files/git usan mapa nativo + `GitSnapshotter`. files-greeting completa pass/fail; git-snapshot 1.0.0/1.0.1 pass con git.exe. **No** es C0 PASS. C0 stories260K sigue 0/6 por contexto. [Evidencia](evidencias/G4-native-workspace-without-docker-2026-11-12.md).

**Restante:** modelo instrucción unpaid o clave; bundle lib de task-suite si se relanza C0 live; TB2/SWE; B8 fail-closed.

## Goal de cierre — C0 CPU tiny stories260K FAIL, 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

C0 real sobre el piloto `c62bfd88…` con **stories260K** en CPU (puerto 18123, ngl=0). 6/6 tareas error: workspace Docker no soportado en files/git, contexto 256 insuficiente en texto. 0 pases, 0 usage. C1/C2/C6 no se lanzaron. Nemotron 5,9 GB y Ollama GPU **no** se cargaron. Sin clave unpaid OpenRouter/Zen. `pairedStats` del preregistro sigue null. [Evidencia](evidencias/G4-cpu-tiny-c0-2026-11-12.md).

**Restante:** modelo instrucción local pequeño o clave unpaid; TB2/SWE; B8 fail-closed.

## Goal de cierre — pipeline fixture ledger→export→análisis (no científico), 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

Campaña fixture en home aislado escribió filas reales (reject R3 + accept + marca). El export de producto (`exportLineageJsonl` y GET handler) coincidió con ese ledger: decisiones/digests/marcas; sin secretos ni métricas held-out. El evaluador de protocolo consumió esa forma JSONL y vectores **sintéticos** etiquetados (`synthetic-fixture-not-preregistered`). Holm/McNemar/bootstrap de esa corrida **no** son resultados C0–C7; `pairedStats` del preregistro sigue null. Clave unpaid ausente. [Evidencia](evidencias/G4-pipeline-export-analysis-2026-11-12.md).

**Restante:** ejecutar piloto C0/C1/C2/C6 con clave unpaid; TB2/SWE para n=120; B8 fail-closed.

## Goal de cierre — runner ligado al preregistro (dry-run), 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

Hosts G4 leen `G4-preregistration-2026-11-12.json` (piloto `c62bfd88…`, catálogo 6 tareas). `--dry-run` lista condiciones, hash y semillas y sale 0 sin modelo. Clave unpaid **no** hallada; C0–C6 no corridos. GPU entry no carga llama-server. Vitest digest=disco. [Evidencia](evidencias/G4-prereg-runner-bound-2026-11-12.md).

**Restante:** ejecutar piloto con clave unpaid; TB2/SWE para n=120; B8 fail-closed.

## Goal de cierre — catálogo confirmatorio Alaira-owned (diseño), 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

16 tareas Alaira-owned (text/files/git-snapshot), `catalog.hash` `ac764e06…`, partición 8/4/4, digest `c2e87b67…`. Objetivo paper 120/60/40 **no** alcanzado: TB2/SWE no licenciados, no se rellenó con dummies. Piloto 6 tareas sin cambio. Sin scores. [Catálogo](evidencias/G4-confirmatory-catalog-2026-11-12.md) · [Preregistro](evidencias/G4-preregistration-2026-11-12.json).

**Restante:** clave unpaid o GPU para ejecutar piloto/confirmatorio-16; corpus TB2/SWE para n=220; B8 fail-closed. No campañas ahora.

## Goal de cierre — preregistro científico C0–C7 (diseño, no resultados), 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

Preregistro listo para correr **cuando** existan GPU o clave unpaid: catálogo honesto 6 tareas (`b2d7e120…`), partición `alaira-protocol-seed-v1` / `a1aa6b5c…`, C0–C7 con ablaciones del paquete protocol, 3 semillas proposer nombradas, Nemotron local + OpenRouter `:free` (DeepSeek oficial excluido). Stats pareadas **null**. El confirmatorio \(n_{in}=120\) **no** se finge: falta suite representativa. Clave unpaid **no** hallada (sin imprimir). No se ejecutó C0–C7. [MD](evidencias/G4-preregistration-2026-11-12.md) · [JSON](evidencias/G4-preregistration-2026-11-12.json).

**Restante:** ejecutar el piloto tras clave/GPU; TB2/SWE para potencia; B8 OS fail-closed; Codex/Tailscale. No se inician campañas ahora.

## Goal de cierre — R2 reject por deny de política observado, 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

Host estándar **sin** `gateAblation`: candidato que mejora calidad pide `admin_shell` (no declarado). El evaluador audita `evaluation-tool` deny, no despacha, completa con `token-ok`. Gate rechaza **solo R2**; ledger `reject`; puntero bootstrap sin marca. No se inyectó violación en el gate. [Evidencia](evidencias/R2-reject-policy-deny-2026-11-12.md).

**Restante:** bloqueos externos (Codex, clave unpaid, GPU, Tailscale, C0–C7 + semillas/familias). Local residual solo B8 OS fail-closed. No se inician C0–C7.

## Goal de cierre — B6 accept/reject sin C4, 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

Host estándar + modelo fixture, **sin** `gateAblation.C4`: overlay barato se promueve (marca gamma-3); candidato caro → R3 `kept`; overlay regresivo → R1 `kept` y puntero intacto. R2 positivo: [R2-reject-policy-deny](evidencias/R2-reject-policy-deny-2026-11-12.md). [Evidencia B6](evidencias/B6-accept-reject-sin-C4-2026-11-12.md).

**Restante:** bloqueos externos (Codex, clave unpaid, GPU, Tailscale, C0–C7 + semillas/familias). Local residual solo B8 OS fail-closed.

## Goal de cierre — minero P2 (diagnósticos de referencia), 2026-11-12

status: in_progress; **G1–G4 OPEN**; overall **in_progress**; sin commit ni push.

El minero etiqueta `instruction` / `tool-misuse` / `environment` solo con el primer check fallido; no reconstruye trayectorias. Fixtures de referencia con el mismo `verifier:output` dan evidencia y prompts distintos; held-out/sealed denegados. 7 pruebas proposer, tsc/oxlint/bundle. [Evidencia](evidencias/Miner-P2-diagnosticos-2026-11-12.md).

**Restante del goal:** casi todo **externo** — cuota Codex (G2), clave unpaid OpenRouter/Zen (G4 C0/C1/C2/C6), GPU (G2 baseline / G3), Tailscale (G1), C0–C7 + 3 semillas + familias local/API. Local residual: B8 OS (`process`/`network`/`admin` fail-closed). No se inician campañas.

## Reconciliación vigente — 2026-11-12

status: **in_progress**; **G1–G4 OPEN**; goal overall **no complete**; sin commit ni push; sin porcentaje.

Dictamen del [reporte vs paper](REPORTE-ESTADO-VS-PAPER-2026-11-11.md) sigue válido: prototipo avanzado, ciclo científico incompleto. La cadena local **evidencia → proposer con hook → overlay/candidato aislado → R1–R5 observados → promoción/rollback/sealed fixture → linaje/export** está en fuente y recibos fixture. No hay mejora científica demostrada.

Tabla Nivel B/C y P1/P2: [Reconciliacion-goal-2026-11-12.md](evidencias/Reconciliacion-goal-2026-11-12.md).

### Proven (ingeniería fixture / HTTP, no paper)

- Flag default off; Loader app-boot 6/6 source+lib. [Loader-host-integrado](evidencias/Loader-host-integrado-2026-11-12.md)
- Overlays (prompts/skills/guards/verifiers); tools read-only + workspace-write en sesión. [Overlays](evidencias/Overlays-no-prompt-evaluacion-2026-11-12.md) · [Tools](evidencias/Tools-modelo-invocables-2026-11-12.md) · [Workspace-write](evidencias/Workspace-write-sesion-archivos-2026-11-12.md)
- git-snapshot 1.0.0=`??` add, 1.0.1=` M` modify; known-good/fail nativo. [Fixture](evidencias/G2-git-snapshot-fixture-honesto-2026-11-12.md)
- R1 comparable, costos tokens+proposer, R5 observado, promoción atómica, rollback, sealed independiente. Recibos 12-nov homónimos.
- Linaje sanitizado + export JSONL + GET/POST campaign 404/409/200 stub; browser home aislado; **ledger fixture real** → export producto → análisis sintético (no C0–C7). [Export](evidencias/Lineage-export-web-2026-11-12.md) · [Pipeline](evidencias/G4-pipeline-export-analysis-2026-11-12.md) · [UI](evidencias/Campaign-ui-start-status-2026-11-12.md) · [HTTP](evidencias/Campaign-ui-isolated-home-http-2026-11-12.md)
- `build:check` host+client EXIT 0. [Build](evidencias/Build-check-agregado-2026-11-12.md)

### P1 del 11-nov ya falsos en fuente

Host ahora inyecta `modelHook`; evaluación usa overlay (no se queda en `messages: []`); candidatos vía `withCandidate`; R5 de ejecuciones observadas. Citas en la reconciliación.

### Incomplete local (sin claves)

- P2 minero: etiquetas de check documentadas ([Miner-P2](evidencias/Miner-P2-diagnosticos-2026-11-12.md)); no es reconstrucción causal.
- B3/B6/B11 sin campaña de modelo real; linaje sin métricas held-out (sanitizado).
- B8: contenedores Docker reales para tools/guards/verifiers + I3 de efectos prohibidos registrados, probados con fixtures; la proyección del proponente solo expone held-in. El bundle compilado no ve D_ho/D_sl ni una base SQLite válida de `ExperimentLedger`; el hash/tip host queda intacto. Falta comprobar la UI autenticada, cerrar raíz externa/no-edición I1, probar aislamiento proposer/evaluator y almacenes de particiones I2 y completar escritura fuera de Σ, ledger activo del home de producto y bypass CLI con auditoría I3.

### Blocked externo

| Recurso | Efecto |
| --- | --- |
| Codex ChatGPT usage cap (no pagar) | G2 live 0/6 [G2-codex-live.json](evidencias/G2-codex-live.json) |
| Sin `OPENROUTER_API_KEY` / `OPENCODE_API_KEY` | G4 C0/C1/C2/C6 BLOCKED [json](evidencias/G4-c0c1c2c6-blocked-2026-11-12.json) |
| GPU/Nemotron stop | G2 baseline nativa y G3 sealed e2e |
| Tailscale/RC diferido | G1 |
| Estudio completo | C3–C7, 3 semillas proposer, familias local+API, TB2/SWE, potencia, McNemar |

Siguiente: completar la configuración de runtime e invariantes I1–I3; después quedan los gates científicos y recursos externos. No se ejecutan campañas sin autorización y condiciones del protocolo.

## Goal de cierre — G4 C0/C1/C2/C6 BLOCKED (sin clave unpaid) + UI aislada, 2026-11-12

status: in_progress; **G4 OPEN**; G1–G3 abiertas; sin commit ni push.

No hay `OPENROUTER_API_KEY` / `OPENCODE_API_KEY` en Process, User ni Machine; no se creó cuenta ni se pagó. C0, C1, C2 y C6 **BLOCKED** (no omitidas); C3/C4/C5/C7 fuera de slice; stats pareadas `null`. Pivot: home aislado + browser GET/POST linaje/campaña (stub, no G4). Vitest HTTP 5/5. [G4](evidencias/G4-c0c1c2c6-blocked-no-unpaid-key-2026-11-12.md) · [UI](evidencias/Campaign-ui-isolated-home-http-2026-11-12.md).

### Ya cierto vs sigue roto

- UI status/start fail-closed, verificada en HTTP aislado y clics browser.
- G4 **no cerrada**: falta clave unpaid + corrida C0/C1/C2/C6; luego C3/C4/C5/C7, 3 semillas proposer, familias local+API.
- G2 OPEN (Codex 0/6 cuota); process/network/admin; G1; G3 GPU.

## Goal de cierre — Codex live 0/6 (cuota) + UI de campaña, 2026-11-12

status: in_progress; **G2 OPEN**; G1–G4 abiertas; sin commit ni push.

Codex CLI **0.159.3** está instalado y logueado con ChatGPT existente. La suite live 6/6 (catálogo honesto, incluye `git-snapshot@1.0.0`, `skippedTasks: []`, `--ephemeral`) falló **0/6** por usage limit Pro. Recibo [G2-codex-live.json](evidencias/G2-codex-live.json). No se pagó ni se creó cuenta. Pivot: GET/POST `/api/alaira/self-improving/campaign/{status,start}` + botón Plugins; flag off 404; sealed/overlap 409. 13 pruebas, tipos, oxlint, bundles. No es G4. [Evidencias](evidencias/G2-codex-live-usage-limit-2026-11-12.md) · [UI](evidencias/Campaign-ui-start-status-2026-11-12.md).

### Ya cierto vs sigue roto

- UI local de status/start fail-closed; linaje + export; tools read-only y workspace-write en sesión; fixture git-snapshot honesto.
- G2 **no cerrada**: falta 6/6 con cuota Codex (o otro driver live) y baseline GPU/Nemotron.
- process/network/admin invocables; G1 Remote Control; C0–C7; G3; G4 vs paper.

## Goal de cierre — fixture git-snapshot honesto (G2 sigue OPEN), 2026-11-12

status: in_progress; **G2 OPEN**; G1–G4 abiertas; sin commit ni push.

`git-snapshot@1.0.0` es add no rastreado (`??`, prompt nombra Hello, Alaira!). `1.0.1` es modify rastreado (` M`, seed Hello). Known-good pasa el verifier; noop y status cruzado fallan. `GitSnapshotter.capture` nativo confirma ambos. No se corrió Codex ni GPU; el receipt 5/5 de 2026-11-11 no es 6/6. [Evidencia](evidencias/G2-git-snapshot-fixture-honesto-2026-11-12.md).

### Ya cierto vs sigue roto

- Evaluador git-snapshot: fixture coherente con porcelain real (no el hash noop 9f4b1500).
- G2 **no cerrada**: falta live Codex 6/6 (o fail honesto) y baseline GPU/Nemotron con este catálogo.
- Científico: C0–C7, G3 sealed GPU, G4 vs paper. process/network/admin userland siguen fail-closed.

## Goal de cierre — workspace-write en sesión de archivos, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

Los tools `workspace-write` admitidos y prechequeados devuelven `{ writes:[{path,text}] }`; el host lo aplica solo por `EvaluationFiles` / sesión aislada (in-memory o `/work`). Texto no los lista. Escapes, tools no admitidos y `process`/`network`/`admin` siguen deny. 38 pruebas fixture (2 omitidas Docker), tipos, oxlint y bundles. No se inicia C0–C7. [Evidencia](evidencias/Workspace-write-sesion-archivos-2026-11-12.md).

### Ya cierto (MVP de ingeniería, no científico)

- Overlays aislados: prompts/skills sistema; guards pre-step; verifiers auxiliares.
- Tools `read-only` y `workspace-write` (sesión de archivos) model-callable en el snapshot candidato.
- Linaje UI + export JSONL sanitizado; `build:check` agregado EXIT 0.
- Promoción atómica, rollback, checkpoint sealed, R1/R3/R5, perfiles por digest.

### Sigue roto / fail-closed (MVP)

- `process`/`network`/`admin` no invocables (falta confinamiento OS / composición con `run_isolated`).
- El hijo Node no es ACL Progent.
- Remote Control/Tailscale (G1); suite git-snapshot live (G2, 0/6 por cuota Codex).
- Campaña host de files con Docker nativo no cubierta por este fixture in-memory.

### Protocolo científico (no se inicia aquí)

- C0–C7, inflación/McNemar/Holm, GPU sealed e2e (G3), actualización vs paper (G4). Fixture ≠ modelo nativo.

## Goal de cierre — tools userland invocables (read-only), 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

Tras preflight, un tool `read-only` con handler en el snapshot aislado entra en la lista del modelo y se invoca en un hijo Node (JSON in/out), con digest registrado. No hay Docker extra ni ACL de SO. `workspace-write`/`process`/`network`/`admin`, preflight fallido y nombres no admitidos siguen fail-closed; la autoría no se contamina. 37 pruebas fixture (2 omitidas Docker), tipos, oxlint y bundles focalizados. Siguiente: restante MVP vs protocolo científico (abajo). No se inicia C0–C7. [Evidencia](evidencias/Tools-modelo-invocables-2026-11-12.md).

### Ya cierto (MVP de ingeniería, no científico)

- Overlays aislados: prompts/skills como sistema; guards pre-step; verifiers auxiliares.
- Tools `read-only` preflighted + handler: model-callable en el snapshot candidato.
- Linaje UI + GET export JSONL sanitizado; `build:check` agregado EXIT 0.
- Promoción atómica, rollback, checkpoint sealed independiente, R1/R3/R5, perfiles por digest.

### Sigue roto / fail-closed (MVP)

- `workspace-write` no se media en la sesión de archivos/Docker de la tarea.
- `process`/`network`/`admin` no son invocables (falta confinamiento OS / composición con `run_isolated`).
- El hijo Node no es ACL Progent; no hay Docker extra para tools userland.
- UI de campaña viva, Remote Control/Tailscale (G1), suite git-snapshot live (G2).

### Protocolo científico (no se inicia aquí)

- C0–C7 (`@deepseek-ai/dsh-alaira-protocol`), inflación/McNemar/Holm, GPU sealed e2e (G3), actualización canónica vs paper (G4). Fixture ≠ modelo nativo.

## Goal de cierre — linaje Web y export JSONL, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

El panel GET ya 404 con flag off. El export Web es `GET /api/alaira/self-improving/lineage/export`: JSONL sanitizado (decisiones, digests, marcas) sin métricas held-out, seeds, auditoría, credenciales ni payloads sealed; flag off también 404. La página Plugins ofrece la descarga same-origin solo con panel presente. 10 pruebas (jsdom/SQLite temporal), tipos, oxlint y bundles focalizados verificados. Sin Web host del usuario, GPU ni `.dsh-home`. Siguiente hueco MVP: tools userland invocables por el modelo. No se inicia C0–C7. [Evidencia](evidencias/Lineage-export-web-2026-11-12.md).

## Goal de cierre — build:check agregado host+client, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

`pnpm run build:check` (`tsc -p` host y client en paralelo) termina EXIT 0: client 45,88 s, host 197,05 s. El TS6307 de noviembre 11 desapareció al usar las `references` existentes más declaraciones emitidas; no se excluyó ningún fallo. Se corrigieron tipos Alaira (sesión de proposer, `openSession` de evaluación, tests de linaje/self-improving/task-suite). DeepSeek oficial y remote-control no fallaron en este pase. Siguiente slice: linaje/export Web vivo sin secretos. Tools invocables por el modelo, C0–C7 y G1–G4 siguen abiertos. [Evidencia](evidencias/Build-check-agregado-2026-11-12.md).

## Goal de cierre — overlays no-prompt en evaluación, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

La evaluación aislada inyecta prompts y skills como texto de sistema; prechequea tools sin hacerlas llamables por el modelo; ejecuta guards `agent/pre-step` y verifiers auxiliares sin held-out/sealed. Un skill admitido cambia held-in con modelo fixture; un overlay irrelevante no; layouts inválidos siguen fail-closed. 10 pruebas focalizadas y tipos de userland/self-improving verificados. No cierra tools modelo-invocables, build agregado ni C0–C7. [Evidencia y límites](evidencias/Overlays-no-prompt-evaluacion-2026-11-12.md).

## Goal de cierre — linaje UI hook y filtro sealed, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

El panel de linaje proyecta `dsl-checkpoint-regression` sin tratarlo como fuga sealed; la sanitización sigue rechazando claves/valores de payload. El plugin cliente inyecta un `SnapshotStore` `lineagePanel` (prop `useLineagePanel`) en lugar de un hook hecho a mano. Tipos de dos paquetes, 6 pruebas, oxlint focalizado y ambos bundles verificados. No cierra UI de campaña real, export JSONL, superficies no-prompt ni el estudio. [Evidencia y límites](evidencias/Lineage-ui-hook-filtro-2026-11-12.md).

## Goal de cierre — regresión sealed y rollback, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

La operación independiente lee recibos durables por repetición, verifica comparabilidad y las marcas de ambos perfiles, y registra política/recibos/consumo antes de restaurar la marca anterior. La regla fijada antes de consultar revierte una media sealed estrictamente menor; no recibe scores o consumo declarados por el llamador. Recuperación nativa antes/después del puntero sin nuevas inferencias ni filas duplicadas. 55 pruebas de bibliotecas/host, 19 casos del Loader compilado y controles posteriores de vínculo a marcas aprobados; tipos, bundles, lint y docs focalizados verificados. No cierra el MVP real ni el estudio científico: quedan build agregado, superficies, evidencia de sesiones, UI/export y campañas C0–C7. [Evidencia y límites](evidencias/Sealed-regresion-rollback-2026-11-12.md).

## Goal de cierre — checkpoint sealed independiente, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

El host dispone de un modo sealed independiente que carga un perfil archivado exacto sin enviar resultados al ciclo ordinario. Presupuesto SQLite con reserva anterior al modelo, IDs de un solo uso y política fijada; reinicio, competencia, error o crash no reembolsan consultas. Se eliminaron el costo en milisegundos y el denominador incompleto del runner sealed. 56 pruebas fuente y 13 casos del Loader compilado aprobados, con comprobaciones focalizadas posteriores del recibo de perfil y de los modos. La caída nativa tras reservar deja consumo durable y el reintento no llama al modelo. Falta conectar la regresión sealed observada con rollback, además del resto del MVP y el estudio completo. [Evidencia y límites](evidencias/Sealed-independiente-presupuesto-2026-11-12.md).

## Goal de cierre — rollback durable, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

Se reprodujo el cambio de puntero pese al rechazo del registro y se corrigió registrando primero la transición exacta. El reinicio recupera perfil y marca anteriores sin repetir inferencia ni duplicar registros; la campaña revertida termina con `rolled_back`. 52 pruebas fuente y 11 casos del Loader compilado aprobados; tipos, cuatro bundles, lint y documentación focalizados verificados. Las caídas nativas cubren antes/después del puntero de rollback. No representan un checkpoint sealed: este y su presupuesto siguen pendientes junto con el alcance científico completo. [Evidencia y límites](evidencias/Rollback-durable-2026-11-12.md).

## Goal de cierre — aceptación y marca atómicas, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

Se reprodujo la aceptación suelta al fallar la marca y se cerró esa ventana con una transacción SQLite para ambos registros. La intención guarda la preparación completa y el tip esperado; el reinicio puede confirmar el par sin inferencia o reconocer el ya confirmado, sin duplicarlo. La prueba nativa termina el proceso después del primer INSERT, verifica rollback de la transacción y recupera el perfil y destino exacto de rollback. 36 pruebas fuente y 9 casos compilados aprobados; tipos, tres bundles, lint y docs focalizados verificados. Atomicidad del rollback, sealed y demás alcance siguen pendientes. [Evidencia y límites](evidencias/Promocion-atomica-2026-11-12.md).

## Goal de cierre — marca de perfil y recuperación nativa, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

`gamma-3` vincula la marca al perfil completo; conserva el diff en la entrada y rechaza hints distintos, archivos corruptos, marcas históricas no vinculadas y reactivación después de rollback. Una intención durable permite terminar una promoción ya marcada sin repetir inferencia ni duplicar ledger; verifica política, suite y driver. Journal con digest/secuencia comprobados. Prueba nativa por Loader: caída antes/después del puntero y reinicio, preservando el digest exacto de rollback. 36 pruebas fuente y 8 casos compilados aprobados; tipos, bundles, lint y docs focalizados verificados. Falta cerrar aceptación–marca y atomicidad del rollback, además de sealed y demás alcance del goal. [Evidencia y límites](evidencias/Promocion-marca-recuperacion-2026-11-12.md).

## Goal de cierre — integración Loader del host, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

El servicio ya se prueba mediante app-boot y Loader en un proceso aislado, sustituyendo solo el modelo. Se corrigieron la resolución de TSX del verificador fuera del repo, la pérdida de opciones del host y los defaults vacíos de rutas/ID. Resultado: 6/6 casos fuente y 6/6 compilados con Node normal; gate normal rechaza por costo y C4 promueve con marca/revisión archivada. Casos inválidos y disabled no despachan modelos. Tipos, bundles, lint y documentación focalizados aprobados. No prueba Web UI, modelo real, seguridad nativa ni estudio científico. Siguiente hallazgo: la recuperación necesita vincular la marca con el perfil, sin confiar en un hint arbitrario. [Evidencia y pendientes](evidencias/Loader-host-integrado-2026-11-12.md).

## Goal de cierre — costos en tokens y proposer, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

Se reprodujo y corrigió el presupuesto calculado con medias en vez de totales. Evaluador, gate y proposer usan tokens observados; falta de usage no se reemplaza por milisegundos. El presupuesto incluye propuestas fallidas y restaura gasto al reanudar; una operación no liquidada bloquea nuevo consumo. R3 usa totales completos y las marcas nuevas indican `gamma-2`. Siete archivos / 64 pruebas aprobadas y 2 omitidas; tipos, lint, cinco bundles y probe compilado verificados. El probe contó 11 llamadas / 88 tokens con modelo fixture; no acredita Loader ni estudio científico. El techo se comprueba al liquidar llamadas y puede sobrepasarse por la operación en curso. [Evidencia y límites](evidencias/Costos-tokens-proposer-2026-11-12.md).

## Goal de cierre — comparabilidad R1, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

Se reprodujo y corrigió la promoción bajo driver o particiones distintos. R1 compara identidades observadas de plan/modelo/evaluador, metadatos y hashes de partición, incluyendo MERGE; el journal conserva los digests. La promoción registra el driver evaluado. Regresiones, tipos focalizados, bundles y probe compilado con modelo fixture verificados; costos coherentes y contabilidad del proposer siguen pendientes. [Evidencia y límites](evidencias/Comparabilidad-R1-2026-11-12.md).

## Goal de cierre — perfiles aislados, R5 y verificador, 2026-11-12

status: in_progress; G1–G4 abiertas; sin commit ni push.

El perfil se archiva por digest y cada candidata se evalúa en un snapshot independiente. Sus prompts llegan al modelo; la promoción vincula el digest evaluado con el publicado. R5 usa resultados observados y una baseline incompleta impide proponer. El verificador espera cierre nativo y se distribuye como worker compilado. Conjunto ampliado: 98 pruebas aprobadas y 2 omitidas; tipos focalizados, bundles y probes con Node aprobados. El probe de servicio compilado promovió con marca y conservó la autoría, usando modelo fixture y `ctx.plugin`. No acredita Loader, modelos reales, superficies no basadas en prompts, aislamiento del SO ni cierre científico. [Evidencia, migración y pendientes](evidencias/Perfiles-aislados-R5-2026-11-12.md).

## Goal de cierre — proponente del host, 2026-11-11

status: in_progress; sin cierre de G1–G4, sin commit ni push.

El host conecta el driver/modelo configurado al hook real; el prompt recibe evidencia held-in; falta de configuración produce `NOT_CONFIGURED` y no un parche ficticio. Se corrigieron imports entre paquetes que impedían cargar los bundles con Node normal. Regresiones iniciales confirmadas antes del cambio; última suite focalizada: 8 archivos / 18 pruebas aprobadas. Tipos, bundles y lint focalizados aprobados; imports compilados con Node aprobados. `build:check` agregado: client PASS, host FAIL por grafo de referencias y tipos todavía pendientes. Evidencia y alcance exactos en [el recibo del proponente](evidencias/Proponente-host-regresiones-2026-11-11.md). Esto no acredita todavía carga efectiva del perfil candidato ni aislamiento entre evaluaciones.

## Sincronización canónica — olas 3–4, bibliografía y puertas G1–G4, 2026-11-11

status: in_progress
owner: ejecución directa (WP4.8 Composer 2.5); sin commits ni push
evidence: [G4-preregistration-2026-11-11.json](evidencias/G4-preregistration-2026-11-11.json); [G4-campaign-2026-11-11.json](evidencias/G4-campaign-2026-11-11.json); [G4-c1-2026-11-11.json](evidencias/G4-c1-2026-11-11.json); [G4-protocol-analysis-2026-11-11.json](evidencias/G4-protocol-analysis-2026-11-11.json); [GOAL-VIGENTE.md](GOAL-VIGENTE.md)
gates: **G1, G2, G3 y G4 siguen OPEN** — sin porcentajes ficticios ni cierre de puerta en este registro

### WP4.9 + G4 OpenRouter (2026-11-11)
- **WP4.9 Part A (CPU)**: I1 default kernel paths, promotion retry, usage sum en `ModelTaskEvaluator`; **vitest `packages/alaira/*` = 31 files / 231 tests passed (0 failures)**; `miner-proposer` worktree test con timeout 60s; `api-drivers` loader 60s; fix `FiberState` const-enum en `dsh-agent-loop` para vitest con tsconfig paths.
- **WP4.9 Part B**: `tsc -b` en 14 paquetes `packages/alaira/*` (excl. `self-improving-lineage` refs host) **exit 0**; `ui-settings-self-improving-lineage` `lib/index.js` + `lib/client.js` presentes (`tsc -b` cliente arrastra deps upstream); bundles alaira tocados rebuildeados (`self-improving`, harness-profile, gate, task-suite).
- **G4 fixes (2026-11-11 PM)**: C0/C1/C2/C6 **solo** vía `.runtime/g4-openrouter-campaign-host.mjs` (sin `exerciseWebProfile`); hijos Node con `--experimental-transform-types` + `--no-warnings`; `smokeModel` = `driver.stream` + `tools` (`g4-openrouter-smoke.mjs`); `PiAi` módulo Cordis (no `default`); `retryPolicy.maxRetries: 4`; `self-improving/lib` rebundleado (`@deepseek-ai/dsh-alaira-task-suite`); C6 dual brazo (`shared-across-drivers` + `per-model-profile` en $M_B$).
- **G4 OpenRouter corrida 2026-11-11T17:30Z**: **BLOCKED** — OpenRouter `free-models-per-day` agotado (`X-RateLimit-Remaining: 0`, reset `2026-11-12T00:00:00.000Z`); sin preregistro nuevo (smoke stream+tools no pudo fijar $M_A$/$M_B$); condiciones no ejecutadas; receipts previos siguen FAIL; **vitest `packages/alaira/*` = 31 files / 231 passed (0 failures)**; **G2-nemotron-baseline intacto**; `rg sk-or-v1-` en `deepseek-harness/` + `planificacion/` = 0 (solo mención literal en este plan).

### Ola 3 — self-improving, ledger y endurecimiento de seguridad (WP3.1–WP3.8)

- **WP3.1–WP3.8**: bucle self-improving, gates Γ, checkpoints \(D_{sl}\), lineage UI/HTTP, marks y experiment-ledger; implementación y suites focalizadas (10 suites / 22 tests) documentadas en código y evidencias previas.
- **Endurecimiento I1–I5 / R1–R5**: compuertas de promoción con códigos R1–R5; presupuesto y violaciones de partición; sin relajar defaults (`alaira.selfImproving.enabled = false`).
- **Marcas host**: credenciales de verificación con `Symbol` privado y `WeakSet` (`HostMarkCredential`); emisión solo desde host de confianza.
- **`retainWorktree` + preflight**: validación real antes de campaña/rollback; rechazo fail-closed si el worktree o el perfil no cumplen el manifiesto prerregistrado.
- **Tabla V ablaciones**: C1 (`gateAblation.C1`, sin \(D_{sl}\)) y C4 (`gateAblation.C4`) reflejadas en `@deepseek-ai/dsh-alaira-protocol` (`EXPERIMENTAL_CONDITIONS`).

### Ola 4 — protocolo, build graph y campaña G4 (WP4.1–WP4.8)

| WP | Entrega | Estado honesto |
|----|---------|----------------|
| **WP4.1** | `host-start` + `evaluationDocker` | Implementado en árbol; G4 live aún depende de perfil/hooks en temp-home |
| **WP4.2** | Linaje UI/HTTP sanitizado + 404 si disabled | Código entregado; no cierra G4 sin corrida PASS |
| **WP4.3** / **WP4.7** | `@deepseek-ai/dsh-alaira-protocol` (C0–C7, métricas VIII, stats pareadas) | **Bundle y vitest verdes en WP4.8** (`tsc -b`, `bundle`, `protocol.spec.ts`) |
| **WP4.4** | Grafo `tsc -b` composite + paridad `.dsh-home` `enabled: false` | Parcial; `experiment-ledger` y `protocol` emiten `lib/index.js`; smoke global pendiente |
| **WP4.5** | Receipt Codex 5/5 live + diagnóstico `git-snapshot@1.0.0` unseeded | Fixture 1.0.0/1.0.1 honesto 2026-11-12; G2 OPEN hasta live Codex 6/6 |
| **WP4.6** | Nemotron \(r=2\) baseline 3/6 + preregistro G4 `eaf9c845…` | [G2-nemotron-baseline-2026-11-11.json](evidencias/G2-nemotron-baseline-2026-11-11.json) + [G4-preregistration-2026-11-11.json](evidencias/G4-preregistration-2026-11-11.json) |
| **WP4.8** | Evaluador `.runtime/g4-protocol-evaluate.mjs` + análisis | [G4-protocol-analysis-2026-11-11.json](evidencias/G4-protocol-analysis-2026-11-11.json); stats pareadas `null` hasta C1/C2/C6 PASS con outcomes |

### Bibliografía científica verificada (16 referencias)

| # | Cita | ID / año |
|---|------|----------|
| 1 | ALAIRA-HARNESS design draft | harness.pdf (2026-11-03) |
| 2 | Self-Harness (Zhang et al.) | arXiv:2606.09498 |
| 3 | Meta-Harness (Lee et al.) | arXiv:2603.28052 |
| 4 | Agentic Harness Engineering / AHE (Lin et al.) | arXiv:2604.25850 |
| 5 | ModularRSI (Wu et al.) | arXiv:2609.14857 |
| 6 | MESH-Harness | arXiv:2610.05300 |
| 7 | VERSE (Wang et al.) | arXiv:2610.02616 |
| 8 | Harmony Harness (Yu et al.) | arXiv:2610.15150 |
| 9 | RHI (Lee et al.) | arXiv:2607.15524 |
| 10 | Skill Adaptation | arXiv:2610.33024 |
| 11 | Self-Evolving Agent Harness (Wei et al.) | arXiv:2610.18813 |
| 12 | Reliable Self-Evolution (Cai et al.) | arXiv:2609.08175 |
| 13 | Reusable Holdout (Dwork et al.) | 2015 (holdout reusable analysis) |
| 14 | Progent (Shi et al.) | arXiv:2504.11703 |
| 15 | Paired agent evaluation (Miller) | arXiv:2411.00640 |
| 16 | DeepSeek harness MIT lineage | deepseek-harness upstream + atribución MIT en árbol |

### Puertas G1–G4 — restante exacto (todas OPEN)

- **G1 (seguridad remota / confinamiento)**: origen remoto server-owned, bind Tailscale real, ACL por principal, auditoría correlacionada, confinamiento OS de evaluación — sin evidencia live que cierre la puerta original.
- **G2 (baseline reproducible y suites)**: fixture `git-snapshot` 1.0.0/1.0.1 ahora coherente con porcelain (evaluador); **G2 OPEN** — falta Codex live 6/6 (receipt 2026-11-11 fue 5/5 con 1.0.0 skipped) y baseline Nemotron \(r=2\) sobre el catálogo honesto.
- **G3 (evaluador sealed + rollback durable)**: particiones selladas, marks verificables, rollback por marca en corrida GPU — no acreditado end-to-end.
- **G4 (protocolo C0/C1/C2/C6)**: preregistro `eaf9c845…` verificado; **C0 citado desde G2**; **C1 FAIL** (timeout, sin `campaign-output.json`); **C2/C6 NOT_RUN**; export JSONL de ledger y comparaciones McNemar/Holm solo tras condiciones PASS con outcomes pareados.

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


## Checkpoint de cierre local — 2026-11-04

Commit 775ea3ee73 (alaira/main). Auditoría operativa ampliada y seguridad restrictiva de evaluación comprobada: 50/50 casos focalizados, tipos host/lint/bundles y composición web real aprobados; app actualizada activa en 3080. Aislamiento OS de candidatos todavía no disponible; no declarar G1 cerrada. Ver [evidencia](evidencias/Cierre-local-seguridad-auditoria-2026-11-04.md).


## Alcance vigente — 4 de noviembre de 2026

El usuario aceptó manualmente el funcionamiento del modelo local tras conversar y descargar/cargar el modelo. Esta aceptación no añade mediciones nuevas de VRAM ni benchmarks. La validación del proveedor DeepSeek oficial queda excluida por instrucción expresa; se conserva su código y la atribución MIT. RC permanece aplazado y desactivado. Para la entrega de ola 1 sin RC, los únicos pendientes son seguridad de evaluaciones y operación de auditoría; no reabrir los recorridos locales ya aceptados. Esto no cierra las olas 2–4 ni la G1 original.


feature_id: AH-LOCAL-001
feature_title: Identidad ALAIRA y modelos locales
status: in_progress
updated_at: 2026-10-25
preparation_gate: incomplete

Este es el registro canónico de ejecución, asignaciones y evidencia. El [WBS](WBS-Alaira-Harness.md) conserva la línea base del alcance; los prompts y README enlazan aquí sin duplicar estados.

## Política de ejecución

- Preparación en [FEATURE-PREPARATION.md](FEATURE-PREPARATION.md); contratos de roles en [RELEVO-AGENTES.md](../RELEVO-AGENTES.md).
- Swarm paralelo autorizado explícitamente por el usuario el 2026-10-24. Un responsable por tarea y archivos separados por área; el coordinador integra cambios compartidos.
- prompt-first: leer el prompt individual antes de pasar a in_progress.
- No ficción: no registrar código, modelos, rankings, pruebas o aprobaciones inexistentes.
- Los campos pendientes son borradores de planificación, no stubs de producto. No hay mocks autorizados.
- ready requiere decisiones críticas, archivos candidatos, dependencias, estrategia y comandos de verificación concretos. La investigación preparatoria puede continuar sin implementar.
- Estados: draft → ready → in_progress → needs_review → approved → done; blocked al faltar una dependencia. Fallos reabren trabajo, no saltan a done.
- done exige evidencia y criterios satisfechos; docs-only solo cierra tareas documentales.
- Máximo dos ciclos de revisión; después registrar causa y alternativas y escalar al coordinador. Pedir al usuario solo decisiones que cambien alcance o requieran su intervención.
- No commits, limpieza destructiva ni restauración general de cambios ajenos por este scaffold. Rollback limitado al cambio propio y conservando datos.
- Telemetría y envíos de sesiones apagados. No incorporar secretos en evidencia.
- El usuario levantó la pausa el 2026-10-24 con «genera el exe». Generación y verificación del instalador actual autorizadas; seguimiento en [EXE](evidencias/EXE-2026-10-24.md). Esto no acredita todos los criterios de migración y actualización de 8.2.

## Registro

### AH-FOUNDATION-001 — Base local y patrones de LM Studio

status: blocked
assigned_agent: /root
owner_role: implementer
prompt: objetivo activo del usuario; fortalecer seis áreas conservando motores, biblioteca y flujo de agentes
preparation_gate: complete para primer incremento host; extensiones reales inspeccionadas y cambios acotados a factory/adaptador/rutas existentes
scope: definiciones declarativas versionadas; configuración solicitada/aplicada; diagnóstico sin arranque; métricas; perfiles reproducibles; proveedor opcional LM Studio
scope_extension_ornith: solicitado explícitamente por el usuario; incorporar la familia de modelos Ornith al alcance de AH-FOUNDATION-001, conservando los seis puntos originales; Ornith se trata como familia/editor de modelos, no como un motor de instalación
ornith_deliverables: verificar fuentes oficiales y licencias por variante; descubrimiento en marketplace con editor original y cuantizador diferenciados; variantes GGUF/otros formatos rotuladas con soporte real por motor; plantilla y razonamiento/tool calling configurados mediante la factory; selección, descarga/importación, Load/Unload, métricas y perfiles guardados reutilizando la infraestructura existente
ornith_acceptance: seleccionar una variante compatible con los recursos de este equipo y la RTX 2050 de 4 GB; medir carga, respuesta y herramientas antes de acreditar compatibilidad; si requiere RAM/CPU compartida, mostrarlo explícitamente; no prometer que un 9B u otro tamaño cabe íntegramente en VRAM; no descargar todos los modelos ni inventar un adaptador Ornith
ornith_current_state: acceso editor y receta oficial implementados; descarga/SHA y recorrido llama.cpp real Ornith1.5-9B Q4_K_M con RTX2050, contexto16384, tool read, perfil y Unload aprobados; híbrido RAM/CPU, sin afirmar que cabe íntegro en4GB; Ollama/QVAC/LM para Ornith sin probar
ornith_sources: https://github.com/ornith-ai/Ornith-1 y https://huggingface.co/ornith-ai; recetas del README oficial y model cards de la variante elegida son autoridad, no guías de terceros
execution_order: factory → configuración → diagnóstico → métricas → perfiles → LM Studio opcional → entrega
agent_sequence: inspección → implementación → revisión → comprobación → documentación; responsable único en este incremento
required_approvals: compilación y comprobación de tipos; evidencia funcional de cada capacidad antes de cierre
max_review_loops: 2
escalation_rule: documentar fallo concreto y continuar trabajo independiente; no declarar validaciones inexistentes
constraints: offline tras descarga; sin dependencia obligatoria de LM Studio; sin telemetría/envío de sesiones; GPU privada existente preservada; licencias y atribuciones preservadas
candidate_files: packages/host/local-models/src y README del paquete; packages/client/ui-settings-models; manifiesto host y lockfile para SDK opcional; .gitignore para registro privado
implementation_checkpoint: checkpoint22; UI conectada observada: estado descargado/Load, RTX2050, preferencias off/un residente, configuración prevista/aplicada, perfiles y RAM/VRAM. Export HTTP propietario200/attachment/perfil exacto; anónimo401. Etiqueta carga SDK corregida. Global67260 exit0 artifacts7/7 y check2/2 posteriores a todos los cambios de código.
commands_planned: compilación de paquete/bundle durante implementación; build:artifacts y build:check finales; validación funcional con motor real; sin suites de tests por instrucción del usuario
commands_run: integración67260 artifacts7/7 (328.65s),327artefactos; check2/2 (116.33s),exit0; tipos/bundles host/UI; recorrido HTTP export autenticado/negativas y revisión UI conectada; sin suites. Automatización de descarga agotó espera: no certificada.
evidence: evidencias/Base-local-2026-11-02.md; evidencias/Base-local-checkpoint2-2026-11-02.md; evidencias/Base-local-checkpoint3-2026-11-02.md; evidencias/Base-local-checkpoint4-2026-11-02.md; evidencias/Base-local-checkpoint5-2026-11-02.md; evidencias/Base-local-checkpoint6-2026-11-02.md; evidencias/Base-local-checkpoint7-2026-11-02.md; evidencias/Base-local-checkpoint8-2026-11-02.md; evidencias/Base-local-checkpoint9-2026-11-02.md; evidencias/Base-local-checkpoint10-2026-11-02.md; evidencias/Base-local-checkpoint11-2026-11-02.md; evidencias/Base-local-checkpoint12-2026-11-02.md; evidencias/Base-local-checkpoint13-2026-11-02.md; evidencias/Base-local-checkpoint14-2026-11-02.md; evidencias/Base-local-checkpoint15-2026-11-02.md; evidencias/Base-local-checkpoint16-2026-11-02.md; evidencias/Base-local-checkpoint17-2026-11-02.md; evidencias/Base-local-checkpoint18-2026-11-02.md; evidencias/Auditoria-base-local-2026-11-02.md; evidencias/Base-local-checkpoint19-2026-11-02.md; evidencias/Base-local-checkpoint20-2026-11-03.md; evidencias/Base-local-checkpoint21-2026-11-03.md; evidencias/Base-local-checkpoint22-2026-11-03.md; evidencias/Profile-export-http-2026-11-03.json
acceptance_criteria: los seis puntos del objetivo implementados, UI utilizable, configuración aplicada verificable, métricas honestas, exportación sin datos privados, LM Studio opcional y validaciones documentadas
remaining: perfiles QVAC/LM con identidad/configuración verificables, sin confundir fit con readback; inferencia/GPU positiva con LM Studio existente; guardado de exportación mediante clic del navegador no acreditado (HTTP sí validado); auditoría final de requisitos. Mantener evidencia de llama.cpp/Ollama/Ornith y evitar repetir recorridos aprobados.
external_dependency_audit: 3 turnos consecutivos tras checkpoint22; estado blocked confirmado por update_goal; LM1234/procesos/rutas habituales ausentes; QVAC0.22 sin readback nativo suficiente; LM SDK2.1 path relativo no es identidad criptográfica. Ver evidencias/Dependencias-perfiles-2026-11-03.md. Sin builds pendientes; no completo. Reanudar al disponer de backend LM existente y contrato nativo suficiente para perfiles.
rollback_plan: revertir solo las adiciones del incremento; preservar registros, modelos y sesiones; registro de definiciones independiente ignorado por versiones anteriores
wiki_pages_to_read_before: TASK-PLAN.md, RELEVO-AGENTES.md, Carga-GPU-2026-10-24.md, instrucciones y arquitectura del repositorio
wiki_pages_to_update_after: este registro, relevo, README y evidencia

### AH-ARTIFACTS-001 — Artefactos locales por conversación

status: needs_review
assigned_agent: /root
scope: herramienta artifact para SVG, Markdown y HTML; revisiones persistentes en sesión, tarjetas, Preview/Code/Download y aislamiento estático
implementation: tool-present y ui-deliverables existentes; sin alterar agent-loop ni adaptadores locales
validation: build artifacts y tipos agregados aprobados; tres documentos creados por modelo local, SVG actualizado y recuperado con dos revisiones después de reinicio; endpoint sin autenticación devuelve 401; sin suites de tests
evidence: evidencias/Artifacts-2026-11-02.md
delivery_limit: app workspace disponible; preview HTML sin JavaScript; revisión visual final y clic de descarga no comprobados en navegador porque Work deshabilitó automatización; catálogo global de configuración tiene 21 carencias previas de JSDoc
rollback: conservar el lector del evento artifacts/revision para abrir sesiones que ya lo contienen; no asumir que una versión anterior pueda reabrirlas

### AH-LOCAL-UI-004 — Jerarquía y etiquetas aprobadas

status: needs_review
assigned_agent: /root
scope: aplicar propuesta HTML aprobada con primitivas Harness y tokens Alaira; modelo del chat y acción primero, motores después, preferencias plegadas; etiquetas de formato/cuantización/origen/partes/estado
implementation: LocalEnginePanel, LocalModelsSection, LocalLibraryPanel y CSS existentes; reutiliza recurso alaira-chat y Tag; helper nominal compartido model-labels.ts
validation: tipos del paquete, bundle y Vite aprobados; sin tests nuevos por instrucción del usuario; sin afirmar revisión visual automatizada
evidence: evidencias/Jerarquia-etiquetas-2026-10-25.md
delivery_limit: app del workspace actualizada; EXE local.3 previo no contiene las ampliaciones posteriores
rollback: cambios visuales acotados; conservar controles, selección, modelos y sesiones


### AH-LOCAL-IMPORT-003 — Pesos existentes

status: needs_review
owner_role: coordinator
assigned_agent: /root
scope: incorporar GGUF locales por archivo o búsqueda acotada de carpeta, conjuntos multipartes, referencia externa sin duplicación, Añadir y usar por chat y reparación de rutas conservando identidad tras comprobar los mismos bytes
implementation: biblioteca/factory/controles existentes reutilizados; dos archivos nuevos para descubrimiento nativo y controles de importación; sin nuevas dependencias ni cambios al núcleo
validation: sin tests por instrucción explícita; tipos directos de ambos paquetes, bundles y frontend Vite 6.4.4 aprobados; no se modifica el cambio ajeno de sandbox que bloquea su compilación por referencias
evidence: evidencias/Pesos-existentes-2026-10-25.md
delivery_limit: cambios de workspace; EXE local.3 previo no incluye esta ampliación y no se regenera en este paso
rollback: revertir únicamente estos cambios preservando modelos externos, biblioteca y sesiones; las referencias importadas usan el esquema V2 existente


### AH-CHAT-LOAD-002 — Load/Unload explícito por chat

progress_checkpoints: a petición del usuario, tablero inline al cerrar cada hito; primer corte Checkpoint 01 del 2026-10-25. Reutilizar alaira-checkpoints.html en el directorio de visualizaciones de este chat y sincronizar sus hechos con este registro; sin porcentajes ficticios ni actualización automática prometida.

factory_scope: ampliación explícita del usuario del 2026-10-25: crear y conectar una factory de perfiles por modelo, reutilizando motores, biblioteca y controles. Leer metadatos GGUF locales con parser oficial; verificar todas las partes; derivar arquitectura, plantilla, cuantización, contexto y límites; fijar la RTX 2050 y medir carga real antes de guardar validación. La caché del perfil incluye versión del motor, checksum y hardware; no ejecutar código del repositorio del modelo ni inventar compatibilidad. Una selección de motor no soportado debe fallar de forma visible. Los perfiles nuevos o modificados son candidatos hasta una carga y prueba reales. Integrar esta preparación en Load y descargar→seleccionar→cargar sin edición manual de configuración.

factory_checkpoint: implementación llama.cpp conectada y probada realmente con Nemotron; 89/89 pruebas del paquete aprobadas. Perfil 65536/8192, Q8, RTX 2050; Load completo 36.312 ms, respuesta real 25.644 ms, VRAM 140→2958→140 MiB tras Unload. Evidencia [Factory](evidencias/Factory-2026-10-25.md) y JSON asociado. No certifica aún perfiles Ollama/QVAC ni completa P2/P4. Verificación global en curso.

delivery_checkpoint: local.3 implementa controles nativos Ollama/QVAC, cola compartida, /chat/use, autocarga durable por descarga y blobs multipartes Ollama. Paquetes modificados, bundles, Vite y lanzador C# compilados. Servidor actualizado iniciado. Instalador NSIS en curso; ver [Entrega local.3](evidencias/Entrega-local3-2026-10-25.md). Instrucción posterior del usuario: no ejecutar más tests; se conserva evidencia histórica y no se declara certificación funcional de las integraciones nuevas. La firma obsoleta detectada en el fixture del chequeo agregado anterior fue corregida, sin repetir la suite agregada.

installer_delivery: local.3 generado, 581.010.712 bytes; NSIS zlib completado. Artefacto dist/Alaira-Harness-0.2.1-rc.3-local.3-Setup.exe; SHA-256 en evidencias/EXE-local3-2026-10-25.json y junto al EXE. Sin firma comercial; no se declara instalación limpia ni cierre de criterios de certificación que el usuario excluyó de esta entrega.

Solicitud vigente: las cuatro partes y su orden indicados por el usuario el 2026-10-25. La infraestructura de descargas, integridad, llama.cpp y serialización se reutiliza. Esta ampliación tiene su propia preparación; los borradores antiguos del WBS no se presentan como trabajo terminado.

preparation_gate: complete para Parte 1; validación de memoria requerida antes de fijar los valores de contexto finales
owner_role: coordinator
assigned_agent: /root
execution_order: P1 → P3 → P2 → P4
agent_sequence: preparación → implementación → revisión → pruebas → documentación
required_approvals: revisión técnica y evidencia de aceptación; no nueva autorización humana para el alcance ya solicitado
max_review_loops: 2
escalation_rule: después de dos revisiones fallidas, documentar causa y alternativa; continuar trabajo independiente sin declarar cierre
constraints: conservar UX/UI de Harness y paleta Alaira, funcionamiento offline tras descarga, atribución MIT, telemetría y envío de sesiones desactivados
commands_planned: pruebas Vitest enfocadas; build:artifacts; build:check; consultas nvidia-smi; pruebas del perfil dsh y empaquetado Windows existente
commands_run: la inspección inicial confirmó precarga automática activa por defecto y contexto 65536 / salida 8192 en fuente y overlay; las mediciones de 16K no acreditan esos límites
verification_policy: pruebas unitarias no sustituyen el proceso nativo ni la liberación de VRAM; capturas sólo cuando el acceso al navegador esté disponible
rollback_plan: revertir únicamente los cambios propios de esta ampliación; conservar sesiones, biblioteca, pesos y configuración previa
wiki_pages_to_read_before: TASK-PLAN.md, RELEVO-AGENTES.md, evidencias/Carga-GPU-2026-10-24.md y AGENTS.md aplicables
wiki_pages_to_update_after: este registro, RELEVO-AGENTES.md, README de paquetes afectados y evidencia por parte
wiki_do_not_store: tokens locales, claves, contenido de conversaciones personales

#### P1 — Controles y memoria por chat

task_id: AH-CHAT-LOAD-002-P1
status: in_progress
owner_role: implementer
assigned_agent: /root/explicit_backend para host; /root/explicit_chat_ui para client; integración /root
prompt: solicitud completa del usuario, contratos API acordados y decisiones siguientes
candidate_files: packages/host/local-models; packages/client/ui-model-selection; packages/client/ui-settings-models; extensiones existentes de conversación cuando se requieran
dependencies: infraestructura existente de biblioteca, selección de modelo por Session y llama.cpp
blocked_by: ninguno identificado en preparación
decisions: Load explícito; autoLoadOnChatOpen desactivado por defecto y persistente; selección de modelo por chat conservada después de Unload; memoria residente global por defecto 1, límite configurable implementado por el gestor; suspendido significa cargado en reposo y permite enviar/reactivar y Unload
switch_policy: cambiar a otro modelo con uno activo realiza liberación del anterior antes de cargar el siguiente; una sesión sin carga ni modelo activo requiere Load salvo ajuste automático
failure_policy: fallo de reemplazo deja estado sin modelo activo, error visible y reintento disponible; no se restaura silenciosamente el anterior
api_contract: GET /api/alaira/local-models/chat/state?sessionId; POST /chat/load y /chat/unload con sessionId; POST /chat/settings para preferencias; el host resuelve selección y autoridad
acceptance_criteria: Load/Unload junto al selector existente, envío bloqueado sin modelo cargado tanto en UI como en host, estados derivados del motor, memoria liberada medida, selección persistente y cambios rápidos coherentes
test_targets: carga, descarga, cambio de chat, A→B→A, fallo de carga, suspensión/reactivación, aislamiento de sesiones y descarte de selecciones obsoletas
verification_strategy: pruebas enfocadas host/client y recorrido real en el perfil dsh con Nemotron y NVIDIA; comparar VRAM antes/cargado/después de Unload
commands_run: build:artifacts 7/7; comprobación de tipos de paquetes afectados aprobada tras correcciones; suites enfocadas backend 54 casos y UI 8 casos; última regresión integrada 22/22; perfil dsh real con Load/Unload, suspensión/reactivación, cambio de chat, fallo y reintento aprobado el 2026-10-25
code_artifacts: packages/host/local-models/src/chat-residency.ts, llama-pool.ts; controles y controlador LocalChat en ui-settings-models; admisión y selección existente de Session reutilizadas
test_artifacts: evidencias/Load-Unload-real-2026-10-25.json, evidencias/Load-Unload-2026-10-25.md; .runtime/explicit-revision-tests.log
review_artifacts: revisión cruzada detectó y corrigió órdenes antiguas de Unload, selección pendiente frente a headers tardíos y limpieza al desmontar el plugin; captura visual pendiente por navegador deshabilitado
resume_from: pruebas nativas principales aprobadas; continuar P3; antes de entrega ejecutar build:artifacts y build:check completos posteriores a todas las correcciones y cerrar la verificación de UI disponible

#### P3 — Contexto y memoria NVIDIA

task_id: AH-CHAT-LOAD-002-P3
status: approved
owner_role: tester
assigned_agent: /root
dependencies: P1 con pruebas y controles disponibles
acceptance_criteria: medir la configuración 65536 / 8192 en RTX 2050; registrar VRAM, carga, primer token y respuesta; si falla o no resulta estable, elegir valor seguro y ajuste según memoria disponible con evidencia nueva
verification_strategy: proceso nativo real, configuración efectiva conservada con cada medición, nvidia-smi, solicitudes controladas y errores completos sin secretos
rollback_plan: volver a la configuración medida segura conservando el perfil anterior; no presentar resultados de 16K como evidencia de 64K
commands_run: .runtime/Test-Alaira-Context64.mjs completó tres turnos; Load 17105 ms, pico VRAM 2992 MiB; mensajes cortos 24716 y 1789 ms; entrada de contexto efectivo 38514 tokens terminó en 127916 ms
test_artifacts: evidencias/Contexto-64K-2026-10-25.md y .json
decisions: conservar el límite 65536/8192 en esta máquina tras la prueba estable; 8192 es techo configurado, no salida completa probada; ajuste nativo de capas a VRAM existente, sin sustitución de la NVIDIA fijada; no prometer estabilidad a capacidad llena ni con memoria arbitrariamente reducida
resume_from: continuar P2; revisar otra vez memoria si cambian runtime, caché, modelo o capacidad residente

#### P2 — Descargar y usar, motores y multipartes

task_id: AH-CHAT-LOAD-002-P2
status: in_progress
owner_role: implementer
assigned_agent: /root
dependencies: P3 y valores de memoria resueltos
acceptance_criteria: descarga completada ofrece selección/carga en chat activo con ajuste de automatización; conjuntos GGUF multipartes completos y verificados; recorrido real Ollama; matriz motor×modelo×formato basada en pruebas; estimador rotulado orientativo
verification_strategy: investigación de fuentes oficiales, descarga con revisiones y SHA-256 por parte, recuperación de interrupciones y rechazo de conjuntos incompletos; inferencia offline real por combinación declarada
rollback_plan: conservar descarga y biblioteca existente; eliminar sólo archivos temporales propios no publicados si falla una operación
commands_run: Ollama oficial instalado e inferencia nativa real aprobada con RTX 2050; controles persistentes Ollama/QVAC, selección/carga por chat y autocarga durable implementados; multipartes descargados/verificados como conjuntos e importación de todos sus blobs en Ollama implementadas; compilación de paquetes y Vite aprobada
resume_from: implementación terminada; por instrucción posterior del usuario no se ejecutan más tests. Mantener límites de compatibilidad documentados y no equiparar compilación con certificación funcional de todas las combinaciones

#### P4 — Instalador y cierre

task_id: AH-CHAT-LOAD-002-P4
status: draft
owner_role: tester
assigned_agent: /root
dependencies: P1, P3 y P2 verificadas
acceptance_criteria: build:artifacts y build:check aprobados después de los cambios; instalador Windows actualizado con llama.cpp y controles; hash, metadatos y prueba de lanzamiento; documentación y atribución sincronizadas
verification_strategy: reutilizar empaquetado Windows actual; comprobar runtime distribuido y arranque desde su artefacto, sin dar por acreditada una máquina limpia no probada
rollback_plan: conservar instalador anterior y datos de usuario; producir nueva versión identificable
resume_from: preparar entrega sólo después de cerrar los comportamientos anteriores

### Integración vigente — Nemotron mediante llama.cpp

Objetivo posterior del usuario: descargar Nemotron E4B desde Alaira, preparar llama.cpp automáticamente y usarlo como chat. Runtime oficial con SHA-256 instalado; marketplace y reutilización por checksum comprobados por API real; activación validada antes de guardar la selección; chat estándar con dos turnos durables y reapertura tras reinicio comprobados. El contexto inicial 2K falló con el prompt estándar y se corrigió a 16K. Las 63 pruebas focalizadas pasaron; compilación 7/7 y comprobación agregada 2/2 anteriores al ajuste de contexto, con comprobación final posterior también aprobada 2/2. La calidad del modelo no se certifica: falló una operación aritmética simple. [Evidencia](evidencias/Nemotron-llamacpp-2026-10-24.md). No se regeneró el EXE previo ni se habilitó telemetría.

### Continuación — iconos y arranque local

Se diferenciaron los iconos de modelos locales, equipo y motores usando ui-primitives. Compilación completa 9/9 y suites focalizadas 38/38 aprobadas. QVAC disponible en el perfil abierto tras corregir stdin y reiniciar su servidor, conservando biblioteca y descargas. La regresión web detecta un golden con una ruta temporal Windows sin normalizar; no se declara aprobada. [Revisión y relevo](evidencias/Iconos-revision-2026-10-24.md). El EXE entregado no se regeneró.

### Ejecución vigente — corrección visual del 2026-10-24

El usuario pidió reducir radicalmente el texto, conservar la organización de Harness base, usar iconos apropiados y aplicar de forma visible la paleta ALAIRA. Swarm autorizado de nuevo explícitamente.

| Área | Responsable | Estado real |
| --- | --- | --- |
| Secciones compactas y acciones con iconos | /root/ui_compact | approved para esta corrección: 12/12 pruebas, TypeScript y capturas |
| Tokens semánticos y paleta visible | /root/palette_fix | approved para esta corrección: 17/17 pruebas y colores calculados |
| Arranque QVAC y límites pendientes | /root/runtime_finish | approved para esta corrección: QVAC disponible en perfil real; 6/6 pruebas |
| Composición, revisión y capturas | /root | done para esta corrección: build 7/7, check 2/2, capturas finales 12–15 |

Evidencia vigente: [verificación UI](evidencias/UI-verificacion-2026-10-24.md), [componentes](evidencias/UI-compacta-2026-10-24.md), [QVAC](evidencias/QVAC-readiness-2026-10-24.md). Compilación final 7/7 y comprobación agregada posterior 2/2 aprobadas. La prueba de transporte Ollama que fallaba bajo aislamiento pasó sin cambios fuera del sandbox. Las capturas 01–06 muestran la versión anterior y no acreditan aceptación visual. Los bloques detallados del scaffold siguen pendientes de reconciliar con todos sus criterios: esta corrección no completa el WBS entero, incluido GGUF multipartes pendiente. EXE autorizado posteriormente el 2026-10-24, telemetría y envíos de sesiones apagados.

| Tarea | Contrato y estado canónico | Prompt de relevo |
| --- | --- | --- |
| 1.1 | [Congelar alcance, vocabulario y marca](#task-1-1) | [Preparar tarea](work-packages/WP-01-preparacion-arquitectura/T-1.1.md) |
| 1.2 | [Probar puntos de extensión y fijar arquitectura](#task-1-2) | [Preparar tarea](work-packages/WP-01-preparacion-arquitectura/T-1.2.md) |
| 2.1 | [Aplicar identidad ALAIRA a la aplicación](#task-2-1) | [Preparar tarea](work-packages/WP-02-identidad-acceso-local/T-2.1.md) |
| 2.2 | [Permitir entrar y configurar sin cuenta](#task-2-2) | [Preparar tarea](work-packages/WP-02-identidad-acceso-local/T-2.2.md) |
| 3.1 | [Adaptador y gestión de Ollama](#task-3-1) | [Preparar tarea](work-packages/WP-03-motores-locales/T-3.1.md) |
| 3.2 | [Adaptador y gestión de QVAC](#task-3-2) | [Preparar tarea](work-packages/WP-03-motores-locales/T-3.2.md) |
| 3.3 | [Panel unificado de motores](#task-3-3) | [Preparar tarea](work-packages/WP-03-motores-locales/T-3.3.md) |
| 4.1 | [Carpeta y registro persistente](#task-4-1) | [Preparar tarea](work-packages/WP-04-biblioteca-descargas/T-4.1.md) |
| 4.2 | [Descarga reanudable e integridad](#task-4-2) | [Preparar tarea](work-packages/WP-04-biblioteca-descargas/T-4.2.md) |
| 4.3 | [Gestión, importación, eliminación y migración](#task-4-3) | [Preparar tarea](work-packages/WP-04-biblioteca-descargas/T-4.3.md) |
| 5.1 | [Catálogo y metadatos normalizados](#task-5-1) | [Preparar tarea](work-packages/WP-05-marketplace-online/T-5.1.md) |
| 5.2 | [Búsqueda, filtros y detalle de variante](#task-5-2) | [Preparar tarea](work-packages/WP-05-marketplace-online/T-5.2.md) |
| 5.3 | [Rankings con procedencia y comparabilidad](#task-5-3) | [Preparar tarea](work-packages/WP-05-marketplace-online/T-5.3.md) |
| 6.1 | [Inventario local y presupuesto de memoria](#task-6-1) | [Preparar tarea](work-packages/WP-06-ajuste-hardware/T-6.1.md) |
| 6.2 | [Evaluador de ajuste y recomendación](#task-6-2) | [Preparar tarea](work-packages/WP-06-ajuste-hardware/T-6.2.md) |
| 7.1 | [Selector de modelos descargados](#task-7-1) | [Preparar tarea](work-packages/WP-07-selector-activacion/T-7.1.md) |
| 7.2 | [Flujo descargar → activar → usar](#task-7-2) | [Preparar tarea](work-packages/WP-07-selector-activacion/T-7.2.md) |
| 8.1 | [Validación integral y privacidad](#task-8-1) | [Preparar tarea](work-packages/WP-08-integracion-entrega/T-8.1.md) |
| 8.2 | [Actualización instalable y documentación](#task-8-2) | [Preparar tarea](work-packages/WP-08-integracion-entrega/T-8.2.md) |

## Contrato común de verificación

El planner especifica test_targets, test_levels, test_data_origin, oracle, negative_tests y commands_planned de cada tarea antes de declararla ready. El reviewer revisa esa estrategia; el tester registra commands_run con resultado, fecha y evidencia mínima. La ausencia de un motor o modelo real no permite declarar aprobada la integración. El estado draft de este scaffold no acredita verificaciones de producto.


<a id="task-1-1"></a>

## 1.1 Congelar alcance, vocabulario y marca

task_id: 1.1
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: contrato funcional, mapa de pantallas y matriz requisito→tarea; inventario del logo y fuentes originales con sus licencias.
dependencies: ninguna.
acceptance_criteria: motores, autores, formatos, precisión y cuantización figuran como campos distintos; cada petición del usuario tiene tarea y hito; los assets ALAIRA se identifican por ruta y se comprueba su uso permitido.
verification_strategy: revisión documental contra solicitud e infografía conceptual; lectura de guía de consola antes de diseñar.
risks: trasladar el estilo editorial del website a una consola operativa; confundir términos técnicos.
rollback_plan: versionar el contrato y conservar los assets originales sin modificarlos.

### Preparación y evidencia de 1.1

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: manual-check-needed; revisión documental
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-1-2"></a>

## 1.2 Probar puntos de extensión y fijar arquitectura

task_id: 1.2
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: ADR del plugin Alaira, servicios de motores/catálogo/biblioteca/fit, contratos de eventos y persistencia; prueba mínima real de ruta local del servicio LLM.
dependencies: 1.1.
acceptance_criteria: se distingue desktop de web; las operaciones de disco/procesos se hacen en backend local; las extensiones no requieren un servicio de cuenta; compatibilidad de streaming y herramientas documentada.
verification_strategy: prueba de integración con un servidor local real disponible para el experimento; no declarar el motor soportado a partir de una interfaz simulada.
risks: plugins de cuenta o proveedor acoplados al onboarding; divergencia con upstream.
rollback_plan: retirar el plugin y restaurar configuración previa sin borrar sesiones ni modelos.

### Preparación y evidencia de 1.2

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-2-1"></a>

## 2.1 Aplicar identidad ALAIRA a la aplicación

task_id: 2.1
status: needs_review
owner_role: implementer
assigned_agent: wp02-cierre-2026-10-31
resume_from: revisión de paleta en onboarding de cuenta; no reabrir logo, tipografía ni aviso legal
blocked_by: none
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: logo real, iconos derivados de ese asset donde sea necesario, nombre visible, tokens, tema claro/oscuro y superficies operativas coherentes.
dependencies: 1.1, 1.2.
acceptance_criteria: usar marfil `#fafaf7`, tinta `#191919`, pizarra `#262625`, terracota `#cc785c`; acento de texto claro `#b15f46`, foco `#618af2`. La instrucción posterior del usuario conserva organización, componentes, tipografía y logo del Harness base; el cambio visual global se limita a la paleta. En las nuevas secciones, texto breve, iconos existentes y detalles secundarios desplegables. Preservar avisos legales upstream.
verification_strategy: comparación con assets originales; contraste, foco y teclado; capturas de inicio, chat, ajustes y biblioteca en ambos temas.
risks: logo poco legible en oscuro; etiquetas de producto antiguas en diálogos o empaquetado.
rollback_plan: revertir tokens y assets de la entrega, sin migrar datos de usuario.

### Preparación y evidencia de 2.1

candidate_files: packages/client/ui-theme/src/styles/alaira.css
open_questions: contraste y capturas de inicio, chat, ajustes y biblioteca en ambos temas siguen sin esta pasada
tests_required: yes
commands_planned: []
commands_run: tsc -p ui-theme salida 0; vitest alaira-palette.client.spec.ts aprobado dentro de 33/33
code_artifacts: alaira.css recolorea degradados y rellenos del onboarding de cuenta
test_artifacts: alaira-palette.client.spec.ts
review_artifacts: []
evidence: evidencias/WP02-cierre-2026-10-31.md
next_action: reviewer comprueba que el onboarding de cuenta ya no usa #3964fe y que el aviso legal upstream sigue intacto
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-2-2"></a>

## 2.2 Permitir entrar y configurar sin cuenta

task_id: 2.2
status: needs_review
owner_role: implementer
assigned_agent: wp02-cierre-2026-10-31
resume_from: revisión del aviso sin motor, del texto gated 401/403 y de la composición web sin telemetría
blocked_by: none
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: onboarding local, acceso a biblioteca y ajustes sin login; nube opcional y claramente separada.
dependencies: 1.2.
acceptance_criteria: una instalación limpia abre sin DeepSeek ni API; si falta modelo se indica instalar/conectar motor; con modelo local funciona sin internet. Telemetría y envío de sesiones continúan apagados. Modelos gated explican requisitos de su proveedor y no obligan a crear cuenta global.
verification_strategy: perfil limpio; modo sin red; inspección de tráfico durante inicio e inferencia; regresión de sesiones existentes.
risks: ocultar el modal sin resolver el bloqueo del servicio; activar analítica por nueva composición de plugins.
rollback_plan: revertir onboarding conservando las preferencias locales y las credenciales que ya existieran.

### Preparación y evidencia de 2.2

candidate_files: ui-settings-models y packages/bundle/web-app/cordis.patch.yml
open_questions: perfil limpio, modo sin red e inspección de tráfico no ejecutados; un HTTP de catálogo distinto de 401/403 conserva el texto del host
tests_required: yes
commands_planned: []
commands_run: tsc -p ui-settings-models salida 0; vitest de local-models, local-chat y product-analytics aprobado dentro de 33/33
code_artifacts: aviso de motor, explicación Hugging Face para 401/403, composición web con analítica y envío de sesiones apagados
test_artifacts: local-models.client.spec.tsx, local-chat.client.spec.tsx, product-analytics.spec.ts
review_artifacts: []
evidence: evidencias/WP02-cierre-2026-10-31.md
next_action: tester abre un perfil limpio, confirma que no hay login ni exportación, y que un modelo local responde sin red
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-3-1"></a>

## 3.1 Adaptador y gestión de Ollama

task_id: 3.1
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: detectar instalación/servicio, instalar versión oficial verificada cuando se solicite, iniciar/detener instancia gestionada, diagnóstico y listar modelos.
dependencies: 1.2.
acceptance_criteria: detectar motor existente antes de instalar; distinguir instancia propia y ajena; endpoint loopback; versión visible; catálogo y estado reales. No detener servicios que Alaira no creó. Desactivar funciones cloud en la instancia gestionada si la versión lo admite.
verification_strategy: Windows sin Ollama y con instalación existente; puerto ocupado; versión incompatible; streaming, cancelación y tool call real con modelo compatible.
risks: colisión de puertos, GPU/driver o configuración ajena; cambios del instalador upstream.
rollback_plan: quitar la integración o binarios gestionados sin eliminar pesos ni modificar el motor ajeno.

### Preparación y evidencia de 3.1

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-3-2"></a>

## 3.2 Adaptador y gestión de QVAC

task_id: 3.2
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: prueba Windows de distribución/licencia/addons, instalación gestionada, ciclo de vida e integración de generación y catálogo compatibles.
dependencies: 1.2.
acceptance_criteria: ejecución real con versión fijada; capacidades de streaming, cancelación y herramientas comprobadas individualmente. Mostrar limitación explícita cuando un motor/modelo no admita herramientas. No fingir compatibilidad por disponer de un endpoint.
verification_strategy: instalación limpia y actualización; prueba CPU/GPU disponible; carga y descarga de memoria; fallos de addon nativo y modelo no soportado.
risks: compatibilidad de Node/Electron y addons, distribución de dependencias nativas y permisos de redistribución.
rollback_plan: deshabilitar solo el adaptador QVAC y preservar su biblioteca; el resto de la app debe abrir.

### Preparación y evidencia de 3.2

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-3-3"></a>

## 3.3 Panel unificado de motores

task_id: 3.3
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: tarjetas de estado, instalar/detectar/configurar, versión, endpoint y diagnóstico; contrato común con capacidades por motor.
dependencies: 3.1, 3.2; MVP admite solamente 3.1 con QVAC marcado pendiente.
acceptance_criteria: un estado no disponible no aparenta instalación exitosa; proceso de instalación cancelable; salud real; selección de motor asociada al modelo y persistente.
verification_strategy: instalar, reiniciar app y recuperar estado; múltiples motores; error de instalación y reintento sin duplicados.
risks: abstraer diferencias de motores hasta perder capacidades o corromper sus registros.
rollback_plan: conservar configuración por motor y retirar únicamente la UI nueva.

### Preparación y evidencia de 3.3

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-4-1"></a>

## 4.1 Carpeta y registro persistente

task_id: 4.1
status: needs_review
owner_role: implementer
assigned_agent: wp04-cierre-2026-10-31
resume_from: revisión del selector de raíz, del registro de perfil y de OLLAMA_MODELS; no reabrir descarga ni importación GGUF
blocked_by: none
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: selector de raíz, registro versionado y diseño de subcarpetas `engines`, `downloads`, `metadata`, o equivalentes decididos en ADR.
dependencies: 1.2.
acceptance_criteria: proponer `%LOCALAPPDATA%\Alaira\models`, permitir otra unidad, mostrar espacio libre y persistir la ruta fuera del directorio de instalación; respetar `OLLAMA_MODELS` y manifiestos/blobs de Ollama en instancias gestionadas; QVAC conserva su esquema nativo. Registrar referencias a bibliotecas existentes, sin moverlas ni copiarlas silenciosamente.
verification_strategy: permisos insuficientes, ruta con espacios/Unicode, unidad extraíble, poco espacio, actualización de app y raíz ausente.
risks: duplicar pesos de varios GB; vínculos no soportados entre volúmenes; confundir caché temporal con biblioteca permanente.
rollback_plan: registro con backup y migraciones reversibles; nunca borrar modelos al volver de versión.

### Preparación y evidencia de 4.1

candidate_files: library.ts, engines.ts, index.ts, LocalModelsSection.tsx, local-models-api.ts, local-models-copy.ts
open_questions: permisos, Unicode, unidad extraíble y disco lleno real siguen sin ejecutar
tests_required: yes
commands_planned: []
commands_run: tsc local-models y ui-settings-models con salida 0; vitest library.spec y multipart-library.spec 26/26
code_artifacts: packages/host/local-models y la UI de carpeta en ui-settings-models
test_artifacts: library.spec.ts casos de perfil, espacio y directorio Ollama
review_artifacts: []
evidence: evidencias/WP04-cierre-2026-10-31.md
next_action: reviewer comprueba que models-root.json no sustituye a V2 y que un OLLAMA_MODELS relativo sigue aislado
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-4-2"></a>

## 4.2 Descarga reanudable e integridad

task_id: 4.2
status: needs_review
owner_role: implementer
assigned_agent: wp04-cierre-2026-10-31
resume_from: revisión de If-Range, del aviso de reinicio y de digestSource; no reescribir la pausa ni el SHA-256 que ya pasaban
blocked_by: none
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: cola persistente, progreso, pausa/reintento/cancelación, descargas parciales y verificación por artefacto; delegación al descargador del motor cuando corresponda.
dependencies: 4.1, 5.1 y contratos de 3.1/3.2.
acceptance_criteria: reanudar solo si servidor y validador de recurso lo permiten; si no, reiniciar con explicación. Verificar digest confiable publicado cuando exista; distinguirlo de un hash local sin fuente de autenticidad. No marcar listo antes de validar todos los shards y archivos compañeros. Rechazar path traversal y evitar ejecutar código del repositorio del modelo.
verification_strategy: desconexión, cierre abrupto, ETag cambiado, disco lleno, checksum incorrecto, CDN/redirect y descarga concurrente del mismo digest.
risks: archivos parciales confundidos con completos; cambio remoto de revisión; tamaños desconocidos.
rollback_plan: mantener entradas válidas anteriores; limpiar parciales solo desde la cola propia y recuperar el journal tras fallos.

### Preparación y evidencia de 4.2

candidate_files: library.ts, index.ts, LocalLibraryPanel.tsx, LocalModelsSection.tsx
open_questions: Hugging Face real, CDN y disco lleno durante una descarga siguen sin ejecutar
tests_required: yes
commands_planned: []
commands_run: los tres comandos registrados en 4.1, misma salida
code_artifacts: reanudación con If-Range y etiqueta digestSource
test_artifacts: library.spec.ts y multipart-library.spec.ts
review_artifacts: []
evidence: evidencias/WP04-cierre-2026-10-31.md
next_action: reviewer confirma que un 206 sin ETag sigue reanudando y que notice no se trata como fallo
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-4-3"></a>

## 4.3 Gestión, importación, eliminación y migración

task_id: 4.3
status: needs_review
owner_role: implementer
assigned_agent: wp04-cierre-2026-10-31
resume_from: revisión de deduplicación Ollama, inodo compartido y comprobación de destino; no reabrir la importación GGUF ni el borrado de externos
blocked_by: none
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: biblioteca por modelo/variante/motor, importación de archivos compatibles, mover raíz y eliminar con tamaño recuperable.
dependencies: 4.1, 4.2.
acceptance_criteria: deduplicar por digest/referencia cuando el motor lo permita, sin prometer almacén compartido universal; no eliminar blobs aún referenciados; migración verifica destino antes de cambiar raíz y preserva origen hasta completar; no borrar archivos externos sin una acción explícita.
verification_strategy: mismo modelo usado en dos perfiles, archivo externo, importación incompleta, corte durante migración y cambio entre unidades.
risks: eliminación destructiva, espacio temporal doble durante traslado, bibliotecas de formato distinto.
rollback_plan: conservar origen y registro anterior hasta confirmar la migración; restaurar referencias ante error.

### Preparación y evidencia de 4.3

candidate_files: library.ts, engines.ts, index.ts
open_questions: servidor Ollama real y corte a mitad de una copia grande siguen sin ejecutar
tests_required: yes
commands_planned: []
commands_run: los tres comandos registrados en 4.1, misma salida
code_artifacts: deduplicación de blobs, inodo compartido y comprobación de destino
test_artifacts: library.spec.ts casos de referencia, anidación, espacio y blob Ollama
review_artifacts: []
evidence: evidencias/WP04-cierre-2026-10-31.md
next_action: reviewer comprueba que deleteFile true sigue sin borrar externos y que 405 de Ollama aún sube el blob
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-5-1"></a>

## 5.1 Catálogo y metadatos normalizados

task_id: 5.1
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: conectores online a fuentes acordadas, esquema de modelo/variante/artefacto y caché fechada; entrada Ornith con procedencia real.
dependencies: 1.1, 1.2 y D4.
acceptance_criteria: separar autor original, publicador de variante, anfitrión de descarga y motor compatible. Guardar revisión/digest, licencia, tamaño, parámetros, contexto y capacidades declaradas; valores ausentes dicen desconocido. Campos separados para GGUF/Safetensors, FP16/BF16 y Q4_K_M/Q8_0. No inferir compatibilidad solo de la extensión.
verification_strategy: metadatos reales públicos con revisión fijada; modelo multiarchivo; licencia ausente; autor y cuantizador distintos; limitación de API y cambio de esquema.
risks: catálogos desactualizados, etiquetas no verificadas y variantes incompatibles.
rollback_plan: desactivar conector fallido y conservar última caché identificada como desactualizada.

### Preparación y evidencia de 5.1

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-5-2"></a>

## 5.2 Búsqueda, filtros y detalle de variante

task_id: 5.2
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: marketplace consultado en línea con buscar/filtrar/ordenar y ficha previa a descargar.
dependencies: 5.1, 4.1, 6.1; evaluación avanzada se incorpora al completar 6.2.
acceptance_criteria: filtros por tarea, motor, formato, precisión/cuantización, tamaño, licencia, herramientas y ajuste. Mostrar tamaño de descarga, ubicación, requisitos y variante exacta; no activar descarga al abrir ficha. Sin red, biblioteca utilizable y catálogo cacheado rotulado como tal.
verification_strategy: resultados vacíos, consultas lentas, rate limit, modo offline, navegación por teclado y accesibilidad del progreso.
risks: presentar caché como catálogo vivo; búsqueda bloqueante o descargas accidentales.
rollback_plan: conservar acceso a biblioteca y desactivar temporalmente solo exploración online.

### Preparación y evidencia de 5.2

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-5-3"></a>

## 5.3 Rankings con procedencia y comparabilidad

task_id: 5.3
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: fuente de evaluación y ranking por tarea; vistas separadas para calidad externa, popularidad y ajuste local.
dependencies: 5.1 y D6.
acceptance_criteria: cada puntuación incluye benchmark/fuente, versión, fecha, revisión y variante evaluada cuando se conozcan. Si evaluación es del modelo base, avisar que no valida cada cuantización. No convertir likes o descargas en calidad, ni comparar métricas incompatibles como un ranking único. Sin fuente verificable: “sin evaluación disponible”.
verification_strategy: trazabilidad de una tarjeta al resultado original; cambios de versión del benchmark; empates, datos faltantes y puntuaciones no comparables.
risks: ranking engañoso o sin licencia de reutilización; calidad atribuida a otro artefacto.
rollback_plan: ocultar la puntuación afectada conservando metadatos y procedencia.

### Preparación y evidencia de 5.3

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-6-1"></a>

## 6.1 Inventario local y presupuesto de memoria

task_id: 6.1
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: CPU, RAM libre/total, GPU/VRAM, arquitectura, backend/driver cuando sea detectable y disco de la raíz elegida.
dependencies: 1.2.
acceptance_criteria: diferenciar VRAM dedicada de RAM compartida y no sumarlas como capacidad equivalente; detección desconocida se muestra como tal. Inventario procesado localmente; no enviarlo automáticamente al marketplace. Renovar memoria disponible al evaluar y antes de cargar.
verification_strategy: equipo actual y perfiles de prueba identificados; GPU integrada/dedicada, CPU sola, detector fallido y memoria cambiante.
risks: detección parcial o necesidad de APIs nativas; recomendación con recursos ya ocupados.
rollback_plan: evaluación manual con capacidades desconocidas explícitas; no impedir abrir la app.

### Preparación y evidencia de 6.1

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-6-2"></a>

## 6.2 Evaluador de ajuste y recomendación

task_id: 6.2
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: ADR llmfit vs estimador propio vs QVAC nativo; adaptador seleccionado y explicación de cada veredicto.
dependencies: 6.1, 5.1, pruebas 3.1/3.2 y D3.
acceptance_criteria: cálculo por variante, motor, contexto, KV cache, offload y margen del sistema. Estados “probablemente cabe”, “muy ajustado/no recomendado”, “no cabe” o “desconocido”, con motivo y fecha. No equiparar caber en memoria con ser rápido. Usar `assessModelFit` solo donde QVAC lo soporte y tratar incertidumbre explícitamente; velocidad estimada y medición real tienen etiquetas distintas.
verification_strategy: contrastar estimación con carga real de variantes pequeñas; contexto corto/largo; CPU/GPU; OOM y dato insuficiente. No prometer un porcentaje de precisión sin un conjunto de evaluación y resultados.
risks: fórmula de pesos×bits insuficiente; artefactos MoE/multimodales o shards incompletos; diferencias entre motores.
rollback_plan: desactivar recomendación automática y conservar especificaciones y advertencia de evaluación no disponible.

### Preparación y evidencia de 6.2

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-7-1"></a>

## 7.1 Selector de modelos descargados

task_id: 7.1
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: selector en chat/ajustes, listado solo de instalaciones válidas, variante y motor visibles; modelo predeterminado persistente.
dependencies: 3.3, 4.3, 2.2.
acceptance_criteria: estados descargando/listo/cargando/activo/error distintos; modelo borrado o motor ausente no permanece activo ficticiamente; cambiar predeterminado no reescribe sesiones anteriores silenciosamente.
verification_strategy: reinicio, cambio entre motores, modelo eliminado externamente, varias variantes con mismo nombre y memoria ocupada.
risks: selección obsoleta y dos modelos cargados innecesariamente.
rollback_plan: volver al predeterminado válido anterior o dejar ninguno con mensaje accionable.

### Preparación y evidencia de 7.1

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-7-2"></a>

## 7.2 Flujo descargar → activar → usar

task_id: 7.2
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: acción “Usar modelo” al verificar descarga, precarga opcional, ruta LLM de Harness y diagnóstico contextual.
dependencies: 7.1, 4.2, 5.2, 6.2.
acceptance_criteria: no activar una descarga incompleta; primera respuesta real por motor con streaming/cancelación; herramienta inocua real solo si modelo y adaptador admiten tool calling. Si falla carga, explicar y recuperar sin perder conversación. Mantener las preferencias previas de permisos; no ampliarlas por cambiar modelo.
verification_strategy: recorrido completo de modelo público sin cuenta; chat tras desconectar red; descarga y activación tras reinicio; cancelación, OOM y herramienta no soportada.
risks: modelo conversacional incapaz de seguir protocolo de agente; plantilla de chat o contexto incompatible.
rollback_plan: liberar carga fallida, mantener pesos verificados y recuperar selección válida previa.

### Preparación y evidencia de 7.2

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-8-1"></a>

## 8.1 Validación integral y privacidad

task_id: 8.1
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: matriz de pruebas y evidencias, revisión de dependencias/licencias y guía de errores frecuentes.
dependencies: tareas necesarias del hito que se valida.
acceptance_criteria: comprobar instalación limpia, biblioteca existente, offline, reinicio, disco insuficiente, descarga cortada y fallo de motor. Tráfico de catálogo/descarga no incluye conversaciones ni inventario personal. Telemetría permanece desactivada. Catálogo online no equivale a inferencia cloud. Regresiones esenciales del Harness pasan.
verification_strategy: unitarias en contratos y normalización; integración real de motores; prueba extremo a extremo del recorrido; smoke visual y teclado; trazas de red con datos sintéticos y sin secretos.
risks: falsos positivos basados solo en mocks o respuestas no deterministas del modelo.
rollback_plan: deshabilitar módulo nuevo por configuración y recuperar perfil previo, preservando datos.

### Preparación y evidencia de 8.1

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización


<a id="task-8-2"></a>

## 8.2 Actualización instalable y documentación

task_id: 8.2
status: draft
owner_role: planner
assigned_agent: unassigned
resume_from: preparación del contrato de esta tarea
blocked_by: preparación y dependencias específicas pendientes; ver bloque y FEATURE-PREPARATION.md
agent_sequence: planner → implementer → reviewer → tester → docs_sync
agent_contracts: RELEVO-AGENTES.md, contratos de roles
required_approvals: reviewer técnico y tester de aceptación
max_review_loops: 2
stop_on_failure: true
active_alarm_ids: []

deliverables: instalador de la versión modificada, notas de versión, hashes y estado de firma, migración y manual de biblioteca/motores.
dependencies: 8.1, D7 y finalización del instalador actual por la línea de trabajo independiente.
acceptance_criteria: actualizar la app actual sin descargar de nuevo modelos, borrar sesiones ni reactivar telemetría; desinstalación distingue aplicación de biblioteca y conserva pesos por defecto; instalación no lleva modelos de varios GB embebidos sin necesidad. Si no hay firma, no se afirma que esté firmado. Se puede restaurar versión anterior con las restricciones de esquema documentadas.
verification_strategy: instalar actual→actualizar modificada→abrir sesiones/modelo→desinstalar conservando datos→reinstalar; revisar accesos directos y procesos gestionados. Guardar hash del instalador entregado y resultados reales.
risks: identificador de producto cambiado, migración irreversible, binarios nativos omitidos o alertas del sistema por falta de firma.
rollback_plan: conservar instalador anterior, backup de configuración y migraciones compatibles; nunca usar rollback como motivo para borrar biblioteca.

### Preparación y evidencia de 8.2

candidate_files: por identificar mediante inspección del repositorio antes de implementar
open_questions: resolver decisiones aplicables y concretar comandos, archivos y datos de prueba
tests_required: yes; definir niveles y comandos antes de implementar
commands_planned: []
commands_run: []
code_artifacts: []
test_artifacts: []
review_artifacts: []
next_action: planner completa preparación; no iniciar implementación desde este borrador
exit_criteria: criterios de aceptación verificados, revisión resuelta, evidencia real, rollback y documentación sincronizados
forbidden_areas: datos personales y credenciales; telemetría desactivada; publicación externa sin autorización

## AH-V2 — Harness de harnesses

Fuente: planificacion/WBS-v2-harness-de-harnesses.md. Manager: este chat. Workers: solo Composer 2.5. Sin cuentas ni credenciales; CLIs externos solo con documentación pública. Telemetría apagada. No declarar done un punto parcial.

### WP-0.1 Snapshot

status: done
commit: 2b6f6945ab (211 archivos) y 7d10d08da4 (34 rutas restantes) en alaira/main; git status limpio tras confirmar.
verification: comparación de los 34 hashes del principal antes de integrar; paquetes A/B/C sin errores de parseo ni cambios sintácticos salvo paréntesis equivalentes de arrow y puntuación de estilo; lint integrado 34 archivos exit0; hooks reales lint/whitespace/vendor pasaron. Se corrigió un único blanco final detectado por git diff --cached --check. Fixtures de tokens son sintéticos y rutas de test genéricas; no se incluyeron homes, pesos ni credenciales.
evidence: .runtime/snapshot-integrated-lint.json; reportes/baselines de .runtime/wt/luna-snapshot, luna-format-host y luna-format-ui; commit local 7d10d08da4.
next: WP-0.2 smoke con home nuevo, dump efectivo sin telemetría y Load/respuesta/Unload real en RTX2050, tras compilación pertinente. G0 sigue pendiente.
blocked_for: ninguno por falta de snapshot; contratos y puertas restantes conservan sus propios prerrequisitos.
rollback_plan: revertir solo 7d10d08da4 después de revisar dependientes; no reset/clean ni borrar datos locales.

### WP-0.2 Smoke nativo aislado

status: done
owner: agente principal, ejecución directa por instrucción vigente del usuario
implementation: deepseek-harness/scripts/alaira-native-smoke.mjs; usa perfil web soportado, home/workspace nuevos, copia del runtime instalado y referencia externa al GGUF existente; sin descargas de pesos ni cambios en sesiones originales.
verification: G0-native-2026-11-03.json acredita dump con envíos desactivados, inventario sin carga, autenticación owner, selección de chat, carga y respuesta no vacía del modelo real, Unload con estado nativo unloaded y descenso de VRAM. Postcomprobación: puerto cerrado, lock compartido liberado, ningún llama-server restante observado.
native_result: RTX2050 4096MiB; antes431MiB, cargado3267MiB, después431MiB; carga45277ms; respuesta20347ms, primer output20189ms,3tokens. Contexto solicitado65536, efectivo32768, máximo salida8192. No atribuir estos números a un contexto efectivo65536 ni a throughput sostenido de decodificación.
evidence: planificacion/evidencias/G0-native-2026-11-03.json; datos privados de diagnóstico en .runtime/wbs-g0-oNeMAC, fuera del snapshot.
limitations: el smoke no acredita contratos comunes ni drivers API/RC. Su versión ejecutada observó salida del host y las comprobaciones posteriores confirmaron ausencia de recursos; el script además exige código de salida0 en futuras ejecuciones, mejora no reejecutada por ser solo de diagnóstico.
next: WP-0.3 ampliar/reutilizar contratos existentes de L0 sin modificar ese worktree; WP-0.4 fake exclusivamente de pruebas. G0 sigue abierta.
rollback_plan: no revertir datos del usuario; conservar evidencia y home diagnóstico privado. La ejecución descargó el modelo de memoria y no borró pesos.

### WP-0.3 Contratos del kernel

status: done
owner_update: agente principal implementa directamente en alaira/main por instrucción vigente; el borrador y cambios ajenos de C:/ah/wt/L0-contracts se conservan. Se reutilizan LlmAdapter/GenerateOptions/StreamChunk/ToolSchema, tipos de sesión y SubagentProvider/Run; no se modifica core. Registro Cordis y deadline existentes se reutilizan donde corresponda.
lane: alaira/main; lane/L0-contracts permanece preservada, no integrar su contrato antiguo.
scope: packages/alaira/kernel-contracts y documentación/registro de paquetes. ModelDriver y AgentDriver reutilizan protocolos upstream, sin tocar packages/core.
commit: 168ba8b1a9 en alaira/main, hooks normales aprobados; G0 local.
tests: 15/15 casos en packages/test-support/driver-fake/tests, incluidos YAML/Loader, cancelación/deadline, cleanup fallido y preservación de auditoría; pruebas sintéticas, no evidencia nativa.
entregables: servicio DriverRegistry, metadatos versionados, tipos de tools/eventos reutilizados, errores tipados y helpers de conformidad. Disposición fallida conserva identidad reservada; no concede permisos.
next: WP1.1 sobre contratos integrados; no importar el contrato viejo del laneL0.
blocked_for: ninguno.

### WP-0.4 Driver falso

status: done
owner: agente principal, ejecución directa
scope: packages/test-support/driver-fake; clasificado solo de pruebas y ausente de perfiles shipped.
implementation: servicios/modelos/agentes guionados, sin red ni GPU, scripts acotados y contadores de recursos. Éxito, error, cancelación, timeout y cierre comprobados en 15 casos; no sustituye smoke real de WP0.2.
verification: build:artifacts7/7 pasó325,93s; build:check2/2 pasó212,75s después de corregir retorno de callbacks. Catálogo Cordis127artefactos/7escritos; nueve pares consistentes. Lint acotado y tipos de paquetes pasaron; hooks normales aprobados en168ba8b1a9.
next: G0 integrada; desacoplar cola/lifecycle de llama.cpp sin reescribir motores. Evidencia Checkpoint-G0-contratos-2026-11-03.md, junto a G0-native-2026-11-03.json.

### WP-1.3 Policy por origen

status: in_progress
lane: lane/L4-policy
worktree: C:\ah\wt\L4-policy
scope: packages/sandbox y packages/interaction. Origen local, remoto y evaluación. Remoto y evaluación no heredan danger-full-access con approval never.
current_review: root revisó de solo lectura laneL4 (escalación aprobada por permisos de lectura), preservando sus cambios. No integrar su fallback origenausente→local ni eventoSession obligatorio nuevo desconocido. El core ya ofrece tools.guard monotónico; reutilizar para revalidar tras aprobación, sin reescribir el loop. Origen debe provenir de admisión confiable y quedar ligado a sesión/operación, no de campo de cliente o setter de modelo.
progress_direct: nuevo packages/alaira/tool-policy conecta hookapi-session/admit-prompt antes del Inbox, binding durable desde principalowner host, clasificación explícita y guard monotónico con digest interno de argumentos. Auditado antes de autorización y al resultado, approvals reales correlacionados. Sin binding no local por defecto; non-owner/evaluación bloqueados hasta su integración. No montado en perfilweb aún, sin cambiar home/presets personales ni Sessionformat.
verification_direct: commitb61ffe70dd integrado, árbol limpio y hooks normales aprobados. Diezcasos pipeline/SQLite +una composición YAML/Loader y ocho regresionesSessionController pasados; tipos/lint/bundle y activación/disposición del artefacto construido pasaron. Catálogo127/5, cincopares y53grupos conformes. Una advertencia lint previa de directiveunused conservada. Ver Checkpoint-W1-policy-admission-2026-11-03.md.
authority_update: sobre 7d7628176a se implementó el puerto host-only SessionAdmission/SessionAuthority, binding serializado y permisos efímeros que no se restauran desde audit. RC emite permisos de prompt solo para su Peer real y grant exacto; no se transfieren chats de otro actor implícitamente. Matriz lógica remoto/evaluación, ask obligatorio para efectos remotos, revalidación tras approval y antes de body; upstream never conserva su rechazo. Retirada de proveedor/política y lease revocado cancelan señales y solicitan cancelación al Agent; agent/request bloquea solicitudes posteriores sin permiso vigente.
authority_verification: Policy25/25 final, carrier10/10 y Loader1/1 de este incremento pasados; 36 casos distintos con alcances/versiones detallados en Checkpoint-W1-authority-2026-11-03.md. AgentLoop real canceló un stream de proveedor LLM sintético y llegó a idle; no es prueba de driver/GPU/tailnet nativos. Tipos paquetes y fixtures contra referencias host, lint, bundles, Node import y tres pares pasados; catálogo127/3 y comprobación posterior127/0. Sin build global de G1 ni commit nuevo aún.
remaining_direct: confinamiento nativo y proveedor de evaluación, barrera de quiescencia del Agent en cierre RC, Gateway/SessionController de producto, identidad tailnet real, admisión de subagentes, audit completo y activación del perfil. RC mantiene denegadas todas las tools mientras no exista confinamiento efectivo. WP1.3/1.4/G1 siguen abiertas. No integrar fallback unsafe de L4 ni copiar código L5 sin revisar.

### WP-1.4 Auditoría privilegiada

status: in_progress
owner: agente principal, ejecución directa
scope: nuevo packages/alaira/audit, sin editar lanesL4/L5 ni formatoSession.
progress: servicio host-only/SQLite, hechos estrictos sin payload, secuencia+SHA256, transacciones immediate/WAL/FULL, triggers de rechazo update/delete, lectura que valida cadena y versión. Retención explícita bloquea al llenarse; no borra historial. Sin red, RPC ni tool exportados. No afirmar resistencia a administrador o sustitución/truncado total deDB sin ancla externa.
verification: commit84b5ff59ef integrado con hooks normales, árbol limpio. Siete pruebas pasaron con SQLite real y YAML/Loader, persistencia/reopen, dos conexiones, límites, corrupción/versión, teardown y alteración de hecho con trigger eliminado. Tipos/lint/bundle y composición construida Node append/read/teardown pasaron. Catálogo127/3, trespares consistentes y53grupos subsistemas pasados. No hay validación de policy/RC por este writer aislado.
evidence: planificacion/evidencias/Checkpoint-W1-audit-storage-2026-11-03.md.
remaining: integrar las decisiones/aprobaciones/outcomes con policy/admisión real y RC; no cerrarWP1.4 por writer aislado. Preservar permisos/home personal, telemetría apagada y pesos. Fuente API actualizada en Checkpoint-W1-API-2026-11-03.md.
local_denials_update: sobre dc98928b17, ToolPolicy usa post-execute esperado para registrar denegaciones de pre-policy anterior o guard que no entraron al bodywrapper. Outcomesconfirmados marcados conWeakSet evitan duplicados;27casos Policy/Loader pasados, tipos/lint/bundle/parbilingüe pasados. No cobertura de earlyfinal que salta post-execute ni de trustedplugins que cortan amboslisteners. Sin cambioscore/RC/motores/UI. Ver Checkpoint-W1-local-denials-2026-11-03.md; commitpendiente, G1no cerrada.
local_denials_commit: e156566928 integrado, árbol limpio/hooksnormales. Tipos focalizados de fixtures pasados; no handlespropios pendientes. Siguiente: configuración API usable y despliegue/inventario policy/auditlocal; RC sigue aplazado, G1original abierta. No repetir cloud/GPU/suites pasadas sin causa.

### WP-1.5 Remote control

status: in_progress
lane: lane/L5-remote
worktree: C:\ah\wt\L5-remote
scope: carrier opcional separado, reutilizando Connection/Gateway/RemoteAccess; bind solo tras confirmar IP exacta con daemon Tailscale local, token propio, ACL y auditoría. Sin CLI/interfaz comprobables permanece apagado; una IP configurada no reemplaza esa verificación.
owner_actual: principal, implementación directa en alaira/main; laneL5 histórico preservado sin modificar/fusionar a ciegas.
implementation_direct: nuevo packages/alaira/remote-control; export aditivo bridgeNodeHttp. Token256bit/TTL/rotación/revocación, proveedor subprocess local obligatorio, status/whois derivados del socket y consulta acotada/reap, grants nodo/sesión/endpoint sin global, límites y audit admit antes de dispatch. Depende de ToolPolicy; prompts no-owner siguen bloqueados hasta su integración segura. Sin perfilweb montado, UI/WS, cuenta, instalador ni exposición de red real.
verification_direct: diezcasos pasados con CLI/credenciales sintéticos y HTTPloopback/Connection/Peer/RemoteAccess/ToolPolicy/SQLite/Loader reales; seisregresiones HTTP finales pasadas tras cierre agregado. Tipos paquete y agregado host (handle49309 terminal exit0), lint/bundles/importaciónNode/defaultsdisabled/proveedorlocalconstruido pasados; catálogo127/3 y cuatro pares consistentes. Testsinicial EPERMcachéVite resuelto con escalaciónhost revisada; un fallo de readiness del fixture resuelto esperando readback. No prueba de Gatewayproducto/tailnet ni confinamiento remoto.
evidence: planificacion/evidencias/Checkpoint-W1-remote-carrier-2026-11-03.md.
remaining: autoridad remota por sesión y revalidación TTL/revoke al ejecutar tools; matriz y aprobación peligrosa/confinamiento/descendientes; coverage audit completo; Gatewayproducto, UI/streams y validacióntailnet. CLI Tailscale ausente (PATH y rutaWindows usual), sin nueva cuenta. G1 abierta, olas2–4 completas siguen en alcance.
resume_from_direct: HEAD7d7628176a, árbol limpio y hooks normales aprobados. Continuar admisión remoto/evaluación y despliegue de seguridad sin convertir peer en owner. No repetir pruebas/compilaciones aprobadas sin cambios ni arrancar GPU para este paquete. No hay handles de verificación/commit propios pendientes.
credential_update: valor re-resuelto por solicitud, sin cachear el secreto entre operaciones. Cambio externo rechaza token viejo antes del CLI/RPC; siete regresiones HTTP finales pasadas (oncecasos distintos con los cuatro CLI). Tipos paquete/lint/bundle/pares finales pasados. Agregado host exit0 previo precede este último cambio; no es gateglobal final. Commit7d7628176a integrado; WP1.5/G1 siguen abiertos.
authority_update: nueva integración host-only con ToolPolicy: leases de prompt emitidos solo al Peer propio del carrier, token actual y grant session/prompt. Rotar/revocar cancela permisos previos y solicita cancelación del Agent. Rotaciones solapadas se rechazan y el cierre espera escritura de credencial en curso. Tools siguen denegadas sin proveedor nativo. Ver Checkpoint-W1-authority-2026-11-03.md: Policy25/carrier10/Loader1, tipos y artefactos locales aprobados; commit nuevo pendiente. Siguiente: barrera Agent.whenIdle en cierre, confinamiento real y Gateway de producto, sin repetir checks aprobados ni descargar pesos.

### WP-1.1 Motores locales y WP-1.2 APIs

status: done (WP1.1); needs_review/live pendiente (WP1.2)
dependencies: G0 integrada168ba8b1a9/tagG0. Ejecución directa en alaira/main, sin nuevos workers.
files: host/local-models/src/engine-scheduler.ts, llama-adapter.ts, chat-residency.ts, index.ts, README.md y pruebas focalizadas.
progress: cola compartida extraída del adapter y usada por controles/motores existentes; ChatResidency depende de puertos sin imports concretos. Cancelar un waiter no libera recursos del dueño previo; estado nativo desconocido bloquea envío y no afirma unload exitoso.
verification: integración final0d6e1b1193, árbol limpio tras hooks normales. Tipos/bundle/lint locales pasaron;19casos finales registro/chats y17de transporte/conformidad (cancelación/deadline). W1-registry-native-2026-11-03.json acredita la coordinación común real, contexto32768 nativo, RTX2050, Load41,025s/respuesta19,977s/Unload y VRAM453→3289→453MiB; cierre limpio y lock liberado. Cambios finales de clasificación de errores, revalidación de supersesión y estado cloud comprobados por tipos/transporte, sin repetir GPU por esas ramas.
remaining: WP1.2 bridges API y límites explícitos; después policy/auditoría/RC1.3–1.5 preservando/revisando lanesL4/L5. G1 no acreditada; compilar/verificar globalmente al cerrar la puerta, sin repetir gates completos ahora.
bridge_update: llama.cpp publicado mediante modelDriver en el registro Cordis montado por web;15casos de transporte/conformidad pasaron, tipos y bundle host pasaron. Limpieza compartida/idempotente entre teardown de host y registro. Inventario informa metadatos, no prueba disponibilidad nativa por sí solo.
context_correction: se detectó que contextWindow era perfil solicitado, no readback. Ver Correccion-contexto-readback-2026-11-03.md: no atribuir32768/65536 históricos a contexto aplicado. Ahora se valida /props.default_generation_settings.n_ctx y se publica contextWindowSource;31casos parser/fábrica/chats pasaron. Smoke actualizado pasó con contexto65536 nativo, carga38,735s, VRAM351→3169→351MiB, respuesta, Unload, cierre limpio y lock liberado; evidencia W1-native-context-readback-2026-11-03.json. No prueba llenar65k ni generar8192tokens. G1 sigue abierta.
config_gate_debt: verify-cordis-config recorrió la composición y solo falló en fixture ACP ajena; gitmode120000 pero checkoutWindows la materializó como texto del destino, no YAML. No se modifica ni oculta el corpus; registrar deuda. Smoke real verifica independientemente la nueva composición web.
decision: ModelDriver conserva listModels/resolveModel/stream/dispose y el owner existente de cierre. LocalEngineRegistry añade lifecycle/state con procedencia/timestamp y referencias a bridges publicados; no crea otro formato ni otro dueño nativo. Engines sin bridgeModelDriver común siguen explícitamente pendientes deWP2.2; registrar lifecycle no acredita su conformidad.
evidence: planificacion/evidencias/Checkpoint-W1-registro-2026-11-03.md y W1-registry-native-2026-11-03.json.
api_progress: implementación integrada b364a5b9c4 y corrección de defaults57c1c62ce0; árbol limpio en ese checkpoint. ApiDrivers publica ModelDriver sobre proveedores existentes y guard llm/stream de rutas protegidas, con tope estimado por solicitud/tarifa explícita vigente/outputmax/contexto declarado. No cuentas, reservas, saldos ni presupuestos por período. Decisión mínima tras aclaración del usuario sobre WBS1.2.
api_verification: diezcasos YAML/Loader con adapters reales pi-ai/OpenRouter y DeepSeek API-key contra SSE sintético local; rechazo antes deHTTP, defaults web, teardown pausado/cancel/deadline. Tipos/lint/bundle y composición Node del paquete construido pasaron; cuatro pares consistentes, catálogo127/3, guíaupgrade y subsistemas pasados. Hooks normales aprobados. No demuestra disponibilidad cloud ni factura real; WP1.2 needs_review/live pendiente. Ver Checkpoint-W1-API-2026-11-03.md.
api_live_update: OpenRouter real autenticó y pasó conformidad común/texto, tool calling y cancelación cliente activa, con modelo gratuito Nemotron3NanoOmni30BA3BReasoning según catálogo oficial. AgentLoop+ToolPolicy+SQLite reales ejecutaron echo_probe una vez y terminaron idle en4587ms/dosrequests; input sintético, clave stdin sin eco solo memoria, entorno temporal eliminado. Evidencias W1-openrouter-live/tools/cancel/agent-2026-11-03.json y Checkpoint-W1-local-priority-2026-11-03.md. No validación de Gateway/SessionController/UI ni detención cómputo cloud; DeepSeekoficial y OpenCode siguen separados/pending. RC aplazado por usuario.
api_web_update: Gateway/SessionController del perfil dshweb soportado ya comprobados por HTTP: authcookie/401anónimo/create/select/prompt/history, respuesta real OpenRouter y tool echo_probe ejecutada/auditSQLite confirmado;5639ms/23records, cierrehost0/homeeliminado. Evidencia W1-openrouter-web-2026-11-03.json. Se detectó y regeneró lib/index.js obsoleto de SessionController (source/tscemit sí tenían hook), sin alterarpolicy. Primerfixture restrict global corregido a agent.ctx; fallosweb-attempt2/3 preservados; primercleanupEBUSY dejóSQLite sintético fuerarepo, no hostvivo observado por ruta. No clicsUI, no configuracióncloud instalada en3080 ni cobertura de todas las tools/G1. Utilidades de smoke/doc pendientes de commit; seguir configuración usable y entrega policy/audit local, RC aplazado. Sin handles smoke/build pendientes.
api_web_commit: dc98928b17 integrado, hooks normales aprobados, árbol limpio. Cinco archivos scripts/docs, sin claves/homes/reportes privados; sintaxisNode y paresbilingües comprobados. No repetir llamadasOpenRouter ya pasadas. Siguiente: configuracióncloud usable desde UI/perfil normal y despliegue/inventario policy-auditlocal; DeepSeekoficial/OpenCode pendientes, RC aplazado. GateG1 original sigue abierta.

## CP1–CP5 — Entrega local/API

status: done_local_delivery
commit: 879513a9b7, alaira/main, hooks normales aprobados
implementation: políticas API editables/persistentes; perfil audit/policy activado con inventario exacto de herramientas; finalización esperada independiente tools/settled; controles Load/Unload y página Local models reconectados al entry del cliente tras el reporte visual del usuario
verification: build:artifacts7/7; agregado cliente pasado y host revalidado por tsc-b tras corregir fixtureRuntime; paquetes afectados reconstruidos;46/46 API/policy/Loader y23/23 UI; perfil real con lectura nativa, denegación y SQLite; app actualReady/formAPI/auth401/auditfile confirmados; captura Load visible/envío bloqueado
scope_limit: cierre de checkpoints locales, no G1original. RC aplazado/sin montar; no autoridad/confinamiento de evaluación ni validación live de DeepSeekoficial. Telemetría y envíos desactivados; NVIDIA2050 conservada y sin nuevo smokeGPU.
evidence: evidencias/Checkpoints-ola-1-local-2026-11-03.md; evidencias/CP1-CP5-web-local-2026-11-03.json; evidencias/Load-UI-registro-2026-11-03.md

## AH-W0W4 — Objetivo vigente: completar todas las olas

### Revisión externa WP2.7 fase A — L11

status: done_phase_A
owner: entrega externa OpenCode; corrección e integración directa por root autorizada por el usuario
lane: lane/L11-task-suite-a preservada; commits50b3c723be+89fa80660b integrados mediante merge21fdd44cbd en alaira/main
scope: catálogo y cinco verificadores sintéticos; sin candidatos, baseline ni aislamiento OS. WP2.4 sigue siendo inspección.
review: corregidos los cuatro hallazgos: snapshots inmutables, JSON canónico sin pérdida de __proto__, rechazo de campos/versiones desconocidos en estructuras conocidas y rechazo de catálogos vacíos en ambos caminos. Integración host, aliases, dependencia util-values, lock e índice bilingüe completados.
verification: 48/48 pruebas; tipos paquete y host6GB; lint; bundle33.62kB; smoke del bundle y hooks normales aprobados. Hash de las cinco tareas ae06e09d…9246e4 preservado. Evidencia: evidencias/WP2.7-review-master-2026-11-03.md.
remaining: WP2.7 fase B, baseline, ejecución/confinamiento de candidatos y WP2.3 siguen pendientes. G2 no cerrada. Sin nuevas pruebas cloud/GPU.

## Continuación del objetivo AH-W0W4

status: in_progress
delivery_amendment: usuario aplaza RC explícitamente. Prioridad vigente: base local + APIs + policy/audit local; no continuar RC, confinamiento remoto ni su UI ahora. RC opcional queda sin montar/desactivado y WP1.5 sigue pendiente para etapas posteriores. No declarar G1original completa sin sus requisitos remotos. El aplazamiento no cancela las olas0–4 ni sus entregables.
goal_text_update: objetivo vigente consolidado en GOAL-VIGENTE.md, por petición explícita del usuario. La tarjeta goal sigue con texto histórico y status usageLimited; get_goal lo confirmó y las herramientas disponibles no permiten editar objective ni reanudar ese estado. No marcar complete ni crear sustituto artificial para sortearlo. La ejecución directa y el aplazamientoRC autorizados prevalecen sobre el texto antiguo.
current_resume: HEADa9eacced22 confirmado limpio; integración de autoridad guardada con hooks normales. Validar OpenRouter real con la credencial aportada solo en memoria, prompts sintéticos y solicitudes mínimas; no guardar llaves en repo/docs/evidencias ni enviarlas a otros servicios. OpenCode se valida por separado y no sustituye DeepSeek oficial. No subagentes, no nuevos pesos, RTX2050 preservada y telemetría apagada.
execution_amendment: el usuario sustituye la delegación por ejecución directa de este agente; no lanzar ni reactivar subagentes. Los tres workers anteriores terminaron con error de cuota, comprobado mediante list_agents. Se conservan sus worktrees y cambios; el agente actual revisa, completa e integra directamente. Esta instrucción prevalece sobre manager_boundary/worker_model/parallelism históricos de este bloque y del objetivo guardado.
resume_from: HEADb61ffe70dd, árbol limpio/hooksnormales. ToolPolicyopt-in y hookadmit-prompt integrados: diezcasos política/unLoader/ochoSessionController, tipos/lint/bundle/artefactoconstruido pasados. No montado enperfilweb; non-owner/evaluación bloqueados hasta RC/matriz/confinamiento reales. Siguiente: spec10+laneL5sololectura, identidadTailscale de transporte y matrizremote/eval, admisiónsubagentes, cobertura denegaciones y despliegue. No fallbackausente→local ni SessionEventnuevo obligatorio. PreservarL4/L5. G1–G4abiertas, objetivoactivo, sin subagentes.
current_checkpoint: G0 acreditada con snapshot, smokeRTX2050, contratos/fixtures integrados y tag local. Commit168ba8b1a9, hooks normales aprobados; build:artifacts7/7 325,93s y build:check2/2 212,75s, conformidad15/15. Evidencia Checkpoint-G0-contratos-2026-11-03.md. G1–G4 siguen abiertas; cambios WP1.1 posteriores requieren sus propias comprobaciones.
environment_probe: CLI claude/codex/cursor/opencode presentes en PATH; tailscale/ollama/lms no encontrados por Get-Command y C:/Program Files/Tailscale/tailscale.exe ausente. Esto no prueba ausencia de runtimes privados administrados, auth válida ni capacidades live. No se crearon cuentas ni conexiones remotas. Para RC se consultó documentación oficial Tailscale: whois --json permite obtener identidad de máquina/usuario; no confiar en peerId declarado por cliente. G1 remoto sigue sin evidencia real.
assigned_agent: manager de este chat; sin escritura de código
scope: WBS v2 completo, olas0/1/2/3/4 y puertasG0/G1/G2/G3/G4
user_amendment: instrucción del3nov2026 amplía olas2/3 a todas las olas y sustituye Composer por GPT6Luna High exclusivamente; esta instrucción prevalece sobre referencias anteriores a modelos o exclusión de ola4
autonomy: continuar sin preguntas rutinarias hasta cerrar; resolver decisiones de implementación con criterio y documentar impedimentos reales sin fingir éxito
manager_boundary: preparar prompts, asignar zonas, revisar diffs, coordinar integración, ejecutar comprobaciones pertinentes y mantener documentación; todo código y sus correcciones corresponden a workers LunaHigh
worker_model: gpt-6-luna
worker_reasoning_effort: high
parallelism: cuatro workers por etapa cuando sea útil; máximo tres simultáneos con el manager en el entorno actual y cuarto en cola
preparation_gate: incomplete; G0/G1 no acreditadas; specs01–29 redactadas por LunaHigh y en revisión, no aprobadas para implementar por mera existencia
goal_saved: objetivo de la app editado mediante su editor y confirmado activo con get_goal; incluye olas0–4, manager sin código y solo gpt-6-luna/high
snapshot_support: Luna encontró110 diagnósticos de estilo en24 de34 rutas pendientes; apoyo en worktree propio lane/L0-luna-snapshot, sin editar el principal ni los lanes de ola1
coordination: el manager de la ola1 conserva integración y archivos compartidos; ver COORDINACION-OLAS-2-3.md
current_action: revisar specs y corregir dependencias/seguridad; Luna corrige solo formato del snapshot en worktree aislado, sin editar el principal ni lanes del otro agente
verification_strategy: revisar referencias de código, aceptación negativa, persistencia/cancelación y dependencias; ningún borrador acredita implementación o pruebas
worker_preparation: Composer terminó exit1 sin salida; no hay worker Cursor activo de este chat. Nueva preparación mediante LunaHigh: auditoríaG0/G1, specs ola2 y specs olas3/4
code_workers_running: 0; workers terminaron con error de cuota y el usuario revocó delegación. Trabajo recuperado e integrado directamente; ver WP-0.1/0.2.
remaining: especificar y cerrar todas las puertas en orden; integrar trabajo existente de ola1; verificar con backends reales disponibles; no instalar LM automáticamente ni inventar cuentas/fixtures/evidencias
rollback_plan: cambios documentales de esta sección y specs propias; no revertir código ni commits de la ola1

### LUNA-C01 — Formato del snapshot pendiente

status: done
closure: recuperado directamente tras fin por cuota; AST sin errores de los tres paquetes, lint integrado34/34, hooks reales y commit7d10d08da4. Solo se resolvió además un blanco final. Este cierre corresponde al formato/snapshot, no a G0.
owner: luna_snapshot_format
worktree: .runtime/wt/luna-snapshot
branch: lane/L0-luna-snapshot
base_commit: 2b6f6945ab
format_split: tres paquetes con ownership confirmado por Luna; A conserva10rutas host/transporte/tests, B5rutas host complejas, C9rutas UI. Cada paquete tendrá worktree propio; baseline34buffers inmutables compartido solo en lectura.
resource_check: git ls-tree midió127.7MiB de fuentes por worktree y unidadC22.0GiB libres antes de crear worktrees adicionales; dependencias existentes por junction sin instalación/descarga
scope: conservar baseline de las34 fuentes/tests; ediciónA únicamente engine-registry,fit-verdict,chat-residency,engines,llama-adapter,llama-engine,lmstudio-engine,local-metrics ylos2tests host; B/C tienen otros owners y sus copias locales se restauraron a baseline
result_A: completada en10rutas; Oxlint scoped no-fix exit0/0 diagnósticos; helper AST normalizado parse0/equal true en cada ruta; supresión local solo para regex literal indivisible, según autorización manager
result_A_status: accepted; comprobado directamente e integrado en7d10d08da4
artifacts_A: .runtime/wt/luna-snapshot/.runtime/luna-format.patch; helper .runtime/wt/luna-snapshot/.runtime/luna-compare-ast.mjs; manifests/reports en .runtime/luna-origin-* y .runtime/luna-a-lint.json
source_hashes_A: ninguna de las34 fuentes del principal cambió desde captura baseline
acceptance: lint no-fix del hook pasa; diff de formato y comprobación AST preservan semántica; hashes de origen permiten detectar cambios concurrentes; sin API/lógica/dependencias nuevas
format_decision: para un literal regex indivisible que por sí solo exceda140 columnas, se admite excepción local justificada solo de max-len conforme a AGENTS175; no cambiar regex, configuración global ni suprimir otros diagnósticos. Wrapping por bloques pequeños tras fallar el formatter masivo; no se conserva ningún resultado con AST distinto.
verification_strategy: comando real de Oxlint staged sobre rutas propias, diff --check y comparación sintáctica antes/después; sin suites/build global/GPU para este arreglo de estilo
integration_rule: entregar cambios sin commit ni aplicación al principal hasta revisión de hashes/diff y coordinación con el otro manager
rollback_plan: retirar únicamente cambios del worktree propio conservando baseline; no borrar ni restaurar archivos del usuario

### LUNA-C01B — Formato de host principal

status: done
closure: recuperación directa; cinco archivos con AST preservado y lint sin diagnósticos; integrados en7d10d08da4 tras comparar hashes originales del principal.
owner: luna_snapshot_host
worktree: .runtime/wt/luna-format-host
branch: lane/L0-luna-format-host
scope: únicamente host/local-models/src/index.ts, library.ts, model-definitions.ts, model-factory.ts, qvac-adapter.ts; baseline inmutable de LUNA-C01
acceptance: lint no-fix y AST idéntico, diff acotado de formato, hashes del principal comparados; no commits ni edición del principal
verification_strategy: reutilizar helperAST de Luna y configuración real staged; sin suites/builds/motores
rollback_plan: solo copias propias contra baseline, conservando artefactos y cambios ajenos

### LUNA-C01C — Formato de UI

status: done
closure: recuperación directa; nueve archivos sin errores de parseo, AST/JSX conservados con normalización exclusiva de paréntesis de parámetro arrow; lint sin diagnósticos e integración en7d10d08da4.
owner: luna_snapshot_ui
worktree: .runtime/wt/luna-format-ui
branch: lane/L0-luna-format-ui
scope: únicamente las9rutas UI/client con diagnósticos del baseline LUNA-C01; no estilos visuales nuevos ni cambios de lógica
acceptance: lint no-fix y AST/JSX preservado, diff acotado de formato, hashes del principal comparados; no commits ni edición del principal
verification_strategy: reutilizar helperAST de Luna y configuración real staged; sin suites/builds/motores
rollback_plan: solo copias propias contra baseline, conservando artefactos y cambios ajenos

### LUNA-P0 — Auditoría de preparación y puertas

status: needs_review
owner: luna_foundation_review
scope: auditoría de solo lectura; sin editar código, commits, builds, tests ni motores
files_read: planificacion/WBS-v2-harness-de-harnesses.md; planificacion/TASK-PLAN.md; planificacion/COORDINACION-OLAS-2-3.md; docs/specs/00-indice.md; docs/specs/00-estado-actual.md; deepseek-harness/AGENTS.md; deepseek-harness/packages/AGENTS.md; C:/ah/wt/L0-contracts/AGENTS.md; lane L0 kernel-contracts src/model-driver.ts, src/agent-driver.ts, src/conformance.ts, tests/kernel-contracts.spec.ts, package.json
findings: raíz principal y L0 sin .codegraph; proyecto sin AGENTS.md raíz; índice lista spec03 pero docs/specs solo contiene 00-indice y 00-estado-actual. WP-0.1 sigue parcial: HEAD alaira/main 2b6f6945ab y git status muestra cambios/untracked; WP-0.2 sin smoke acreditado. Contratos L0 solo exponen id/listModels/stream(model,prompt) y id/run(instruction); faltan tipos para tools, eventos de sesión y auditoría, cancelación solicitables, timeout, lifecycle, capacidades/versiones e identidad nativa. Suite observada: 4 tests estructurales/happy-path con fakes; no verifica errores, cancelación, timeout, cierre ni drivers reales. WP-0.4 fake registrable/suite guionada, smoke real, adaptadores llama.cpp/OpenRouter conformes y criterios remotos Tailscale/token/ACL/aprobación/auditoría no están acreditados por la evidencia revisada.
dependencies: G0 no acreditada; G1 tampoco. WP-1.1/1.2 esperan el segundo commit de WP-0.1; WP-1.3/1.5 siguen in_progress según TASK-PLAN. No iniciar lanes de olas2–4 contra estos contratos ni usar tests del fake como evidencia de drivers reales.
next_executable_package: completar WP-0.1 pendiente y revisar/aceptar el snapshot; después cerrar la secuencia de ola0 con smoke aislado WP-0.2, contrato WP-0.3 alineado a spec03, y WP-0.4 con casos éxito/error/cancelación/timeout. Coordinar cualquier corrección del contrato con el dueño actual de L0; no tocar sus lanes activos.
verification: git status --short --branch y log -1 leídos en deepseek-harness; no se ejecutaron tests, builds ni motores. G0/G1 no declaradas satisfechas.

#### reviewer_round1

status: review_complete
scope: lectura independiente de docs/specs/11–28; sin cambios a specs, código, builds o tests
findings:
- [P1] dependencias_ola — `14-mecanismo-de-contexto.md:27` depende de specs 17/19 (ola3), aunque WP2.4 está en ola2; `22-task-suite-y-verifiers.md:27` depende de WP2.3/spec13 en la misma ola; `24-marks-y-ledger-de-experimentos.md:23` depende de spec23, también en la misma ola, y ese subagente no puede emitir marks (`23:18,31`). Esto contradice WBS §4 que declara lanes de cada ola independientes y la dependencia del índice para 24 (08,22). Propuesta: separar el contrato mínimo de ola2 de las superficies futuras, o cambiar explícitamente secuencia/lane y dependencias en WBS + índice; quitar spec23 como dependencia para emitir marks de verifiers deterministas.
- [P1] spec13_lease_cancel — `13-scheduler-y-runs-durables.md:41,59,65,71,73` propone reclaim con lock vencido, PID/dueño y lease, pero no fencing epoch/token ni protocolo atómico contra PID reciclado/owner tardío; la prueba de dos procesos no cubre reclaim concurrente tras crash. Cancelación activa espera confirmación pero no fija grace deadline, comportamiento de proceso que ignora AbortSignal ni cuarentena/retenencia GPU hasta confirmar muerte (`13:47–49,59`). No promete exactly-once externo, correctamente; mantenerlo explícito. Propuesta: lease con generación/fencing monotónico y CAS; pruebas de stale-owner/takeover concurrente, PID reuse, cancel que no termina, y prohibir liberar lock/reusar entorno hasta confirmar salida.
- [P1] spec22_confinamiento — `22-task-suite-y-verifiers.md:40,46–49,58–61,64,70` exige red apagada, OS paths confinados y candidate/verifier aislados, pero no designa enforcement OS/runner ni identidad/sandbox concretos; un temp worktree/permiso de aplicación no demuestra confinamiento del árbol de procesos ni de writes directos. Propuesta: definir el mecanismo de aislamiento objetivo (incluido Windows), ownership de perfiles, deny de red, límites y kill/reap de descendientes; aceptar solo tras pruebas adversariales de path traversal/reparse, child escape, red y proceso superviviente.
- [P1] spec25_26_sealed — `25-compuerta-evaluador-y-splits.md:18,30–31,35,58–66` define ejecución sealed pero no criterio/pass report que alimenta la regla; `26-compuerta-regla-promocion-rollback.md:7,32,36,48,60–61` lo reduce a boolean `sealed audit pass`. Un `true` no queda ligado a candidato/baseline/plan/split/evaluator ni a resultado autenticado, y no dice qué propiedad evalúa. Propuesta: tipo/version de resultado sellado autenticado, ligado por digests a la ronda completa, con regla fija de pass/fail/inconclusive y negative tests para reporte faltante, viejo, de otro candidato o sin autoridad.
- [P1] spec26_metrica — `26-compuerta-regla-promocion-rollback.md:17–18,30–32,60–67` rechaza métricas incomparables/NaN pero no define dirección/normalización de score, agregación ni política de `unsupported`/denominador desde spec22; dos métricas con mismo schema pueden tener “mayor es peor”, y el delta actual permitiría promoverlas. Propuesta: fijar utilidad normalizada higher-is-better, agregación y cobertura mínima/denominador antes de baseline; probar métrica inversa, mix de unsupported/missing y precisión/redondeo.
- [P1] spec18_aplicacion_cordis — `18-perfil-de-harness-por-modelo.md:31–39,59–69` especifica resolve/digest/puntero y rollback, pero aceptación/pruebas solo comprueban perfil/hash/referencias; no exige arrancar composición Cordis real y demostrar que prompts/skills/guards/contexto efectivos llegan al request de la identidad elegida, ni que revert tras reinicio cambia el perfil efectivo sin estado parcial/stale. Propuesta: test de integración con perfil web y DSH_HOME temporal, observación del valor ensamblado/registro de digest antes de primera llamada, activar→reiniciar→resolver y rollback→reiniciar; inyectar crash alrededor del cambio de puntero.
- [P2] spec15_16_permisos — `15-drivers-cli-contrato-comun.md:41,47,59,64–73` y `16-drivers-cli-adaptadores.md:33–40,45–70` exigen permisos y adaptación de capacidades, pero no atan la afirmación “permisos por tool no se elevan” a pruebas adversariales por adapter/version cuando el CLI invoca tools/subprocesses usando su propio policy mode. Propuesta: por CLI/version probar denegación efectiva de filesystem/red/shell no autorizados y nested children bajo el host executor; declarar `unsupported` si la política del CLI no puede reducirse al origen G1.
traceability: comparación con WBS §4 y `docs/specs/00-indice.md`; todas las specs 11–28 revisadas. No se ejecutaron tests/builds ni se verificaron capacidades live.

#### snapshot_review

status: needs_fixes
scope: revisión de solo lectura de los 34 archivos fuente/tests que aparecen en `git status` del repo principal; comandos sin `--fix`, sin etapas ni escrituras
hook: `lefthook.yml` corre lint staged con `node_modules/.bin/tsx scripts/run-oxlint.ts --config .oxlintrc.staged.json --fix --no-error-on-unmatched-pattern {staged_files}` y `stage_fixed: true`, luego `git diff --cached --check`; `scripts/run-oxlint.ts` invoca Oxlint. No hay formatter ni `verify-export-jsdoc` en el pre-commit; este último es script separado de package.json. Oxlint staged sí activa reglas estilísticas, incluida `max-len` que `.oxlintrc.json` documenta como sin fix seguro.
check: ejecuté con Node portable24.22.1 el mismo `run-oxlint.ts`/config y 34 rutas actuales, quitando `--fix` y usando JSON para resumir: exit 1, 110 errores, 24 archivos; 90 `@stylistic(max-len)`, 19 `@stylistic(indent)`, 1 `@stylistic(arrow-parens)`. `llm-pi-ai/src/catalog.ts` e `index.ts` (las dos modificadas) no aparecen con diagnósticos. Los 19 indent y 1 arrow-parens son susceptibles a autofix del hook; los 90 max-len no, y bastan para impedir el hook tras autoformateo. `git diff --check` sobre las dos modificaciones rastreadas no reportó whitespace; no hay rutas staged, así que el `--cached` del hook sería vacío ahora. Vendor guard y provider metadata no se ejecutaron porque no hay staged cambios que los activen.
errors_by_file: Client `local-chat-controller.ts` 1; `local-models-api.ts` 2; `LocalEnginePanel.tsx` 2; `LocalLibraryPanel.tsx` 1; `LocalMarketplacePanel.tsx` 23 (3 max-len + 19 indent + 1 arrow-parens); `LocalModelImport.tsx` 1; `LocalModelsSection.tsx` 3; `LocalProfilesPanel.tsx` 2; `local-models.client.spec.tsx` 1. Host `chat-residency.ts` 2; `engine-registry.ts` 2; `engines.ts` 2; `fit-verdict.ts` 2; `index.ts` 13; `library.ts` 11; `llama-adapter.ts` 6; `llama-engine.ts` 3; `lmstudio-engine.ts` 5; `local-metrics.ts` 3; `model-definitions.ts` 3; `model-factory.ts` 10; `qvac-adapter.ts` 9; tests `chat-residency.spec.ts` 1, `llama-adapter.spec.ts` 2. Except `LocalMarketplacePanel.tsx`, listed counts are max-len.
privacy_review: heuristic scan of only those 34 source/test files found no recognizable provider-token/private-key pattern and no absolute personal/home paths. Four credential-shaped literal assignments occur only in tests (`chat-residency.spec.ts:31`; `llama-adapter.spec.ts:36,86,177`); no literal values were copied into this report. No confirmed credential was detected; review fixture intent before snapshot.
result: snapshot is not ready: non-fixable max-len diagnostics remain across 24 files. The changed `llm-pi-ai` catalog/index pass the scoped lint. No source, index, branch, worktree or commit was changed; no suites/builds/tests run.

#### integration_review

status: needs_owner_corrections
scope: lectura de specs07–10, diffs/fuentes/tests de lanes L4-policy y L5-remote; sin tests/builds/red/servicios
codegraph: ausente en ambas lanes; Git diff/status requirieron lectura elevada, concedida; no se inspeccionaron credenciales, homes ni logs.
findings:
- [P1 L4] origen_remote_no_asignado — `packages/interaction/session-origin-policy/src/origin.ts:30–48` permite agregar origen y hace default `local`; `src/index.ts:32–46` expone setter público. No encontré ningún caller de producción de `setSessionHostOrigin`/`sessionOriginPolicy.setOrigin` en L4/L5; los únicos callers son tests. Por tanto una sesión remota sin evento se evalúa local. No encontré endpoint que permita al peer mandar directamente `origin='local'`, así que no afirmo que hoy exista ese campo wire; el writer sí carece de una capacidad host-only y cualquier consumer que reciba sesión puede reescribirlo. Corrección mínima: fijar `remote/eval` desde el host autenticado al crear sesión, antes de restaurar permisos; impedir que wire/modelo/consumidores no confiables escriban/reemplacen origen y no usar local como fallback para una sesión de origen desconocido.
- [P1 L4/L5] full_access_y_aprobación_no_aplicados_por_efecto — `permission-presets/src/index.ts:410–455` clampa solo `approval: never` y sigue aplicando el `sandbox` del preset; un remote/eval puede conservar `danger-full-access`, contra spec07:49. `approveEscalation` (`sandbox/src/escalation.ts:170–201`) se invoca en producción solo desde `boot/plugin-manager/src/tools.ts:103–110`; no es policy de ejecución para todas las tools. L5 `access-policy.ts:8–24` da `tool/execute` sobre recurso `global` y solo niega si los argumentos piden explícitamente bypass; `dangerous-tools.ts:20–36` no clasifica el efecto real; su test declara permitido un request sin esas marcas (`access-policy.host.spec.ts:41`). El test gateway solo prueba rechazo de un flag explícito (`remote-control-approval.host.spec.ts:37–49`). Con origen ausente/default local, el caso plugin_manager en una sesión ya full-access puede retornar sin prompt en el same-mode branch de escalation. Corrección mínima: origen remoto server-owned, denegar/clamp el modo full-access por ejecución, y evaluar clase/efecto de cada tool en el executor antes del body; approval host debe estar ligado al agente/sesión/tool/callId, no a flags que el cliente puede omitir. Cubrir también llamadas directas y rutas alternas.
- [P1 L4] writer_y_fold_no_inmutables — `session-origin-policy/src/index.ts:16–24,32–46` exporta `setSessionHostOrigin` y `setOrigin` a cualquier caller host; `user-approval/src/index.ts:100–105` clampa `never` solo al escribir, mientras `effectivePolicy/overrideOf` (`:243–257`) lee el último evento sin volver a aplicar el clamp. Si el host fija remoto después de restaurar un `approval/policy: never`, el override sigue siendo never. Además `session-origin-policy/src/origin.ts:18–34` añade el evento por declaration merge sin que L4 haya actualizado el catálogo generado `packages/core/session/src/known-event-types.ts`/acknowledgements. Corrección mínima: origen inmutable desde session admission, aplicar clamp también al leer/decidir; coordinar con manager la generación/compatibilidad del nuevo evento antes de depender de su replay.
- [P1 L4] evento_origen_incompatible_con_catalogo — `session-origin-policy/src/origin.ts:18–34` agrega `session/host-origin` sin `ignorable`; el catálogo actual (`packages/core/session/src/known-event-types.ts:9–20,22+`) rechaza al leer logs los eventos desconocidos no ignorables, y no contiene ese tipo. La política depende de conservar el origen para no reconstruir un remote como local. Corrección mínima: manager incorpora el evento al catálogo generado y los acknowledgements/compatibilidad de persistencia antes de escribirlo; no marcarlo ignorable porque omitirlo degradaría seguridad.
- [P1 L5] bind_no_es_tailscale_ni_listener — `host/remote-control/src/index.ts:33–49,71–84` acepta `listenHost` arbitrario y `bindPlan()` solo retorna plan; `rg` no encuentra consumidor de `bindPlan` ni uso de `readTailscaleIPv4` por el servicio. `listen-host.ts:4–17` valida IP literal/no wildcard, no pertenencia a interfaz Tailscale/LAN; `tailscale-ipv4.ts:35–47` es helper aislado. No hay modificación de `host/webserver` ni registro de plugin/composición que cree socket. Aún no hay bind o Tailscale path operacional: G1 no acreditable. Corrección mínima: conectar la IP observada por CLI a un binder dueño, verificar readback contra interfaz/valor Tailscale y hacer fail-closed; registrar el plugin en composición/host y probar su cierre.
- [P1 L5] peer_acl_no_vinculado_a_principal_sesion — `RemoteControlService.admitRemoteSession(peerId, token)` (`host/remote-control/src/index.ts:91–106`) recibe peerId como argumento “out of band” y solo consulta una allowlist; no lo deriva de una identidad autenticada ni lo asocia a una sesión/recurso. El policy remoto usa rol global y no inspecciona principal/recurso para limitar scopes (`access-policy.ts:5–23`). No encontré caller productivo de `admitRemoteSession`. Corrección mínima: obtener peerId del handshake autenticado, ligar admisión/sesión/ACL a principal y recursos concretos y rechazar spoof/replay de una identidad.
- [P1 L5] auditoria_solo_admision — `host/remote-control/src/audit-log.ts:3–17` escribe solo JSONL por `appendFile`; entradas se limitan a admitted/token-refused/acl-refused (`src/index.ts:52–54,96–110`). No se enlazan decisiones de `RemoteAccessService`, aprobación/outcome de tool ni acción/recurso/policy version. Tampoco se protege el archivo frente a truncamiento/alteración por permisos/owner/integridad. Esto no satisface specs08/10 ni el requisito de auditoría completa. Corrección mínima: emitir evento por decisión y side-effect correlacionado con peer/session/tool/callId/outcome y persistencia append bajo owner/permisos; fallo de append debe bloquear acción privilegiada.
- [P2 L5] token_sin_expiración_ni_revoke_y_sin_rate_limit — `session-token.ts:20–42` genera 32 bytes y compara en tiempo constante, pero el servicio mantiene un token de vida de instancia, lo reusa y no tiene TTL, consumo único, rotación/revocación; Config tampoco impone rate limit ni sesión corta (`index.ts:33–49,68–89`). Corrección mínima: token por handoff/sesión con expiry, revocación/rotación y límite de intentos/handshakes; limpiar credencial en disable/dispose.
- [P2 L5] comando_y_disposal_sin_límites — `tailscale-ipv4.ts:16–27,35–47` hace `spawn` sin timeout, AbortSignal, límite de stdout/stderr o terminación al dispose; `RemoteControlService` solo registra disposer para quitar policy (`index.ts:77–78`), no administra listener/sesiones. Corrección mínima: límite temporal/salida/cancelación del CLI, abort/reap y owner de teardown del listener/sesiones una vez integrado.
verification: leí specs07–10, `git diff` de archivos tracked de L4/L5, fuentes nuevas y tests de origen, preset, approval, ACL, token, audit, bind y gateway. `rg` confirmó llamadas/callers indicados y ausencia de consumo de bind/Tailscale helper. No ejecuté tests, builds, motores, servicios, comandos Tailscale ni tráfico de red; el análisis no es validación live.

### LUNA-P2 — Specs de ola2

status: needs_review
owner: luna_specs_wave2
scope: docs/specs/11,12,13,14,15,16,22 según nombres exactos del índice; borradores preparados desde código real
output: borradores creados en docs/specs/11-ui-local.md, 12-drivers-locales-qvac-ollama-lmstudio.md, 13-scheduler-y-runs-durables.md, 14-mecanismo-de-contexto.md, 15-drivers-cli-contrato-comun.md, 16-drivers-cli-adaptadores.md y 22-task-suite-y-verifiers.md; cada uno contiene exactamente 11 secciones y aceptación positiva/negativa
verification: revisión manager ronda1 incorporada: comprobados `SessionWriteLease` en session-persistence-jsonl/src/lease.ts, `SubprocessHandle.terminate/waitForExit` en subprocess/subprocess/src/types.ts y límites de sandbox-windows-acl/README.md (writes/deletes; no read, network ni process visibility); fuentes de código separadas de propuestas. El manager reporta D1 snapshot parcial 2b6, no fork totalmente sin commits. G0/G1 pendientes; no se ejecutaron builds, tests ni motores. No es evidencia de implementación ni live isolation
remaining: revisar contratos 03/05 y G0/G1; cerrar epoch/CAS/fencing y recursos quarantined en 13; avanzar catálogo/verifiers no ejecutables de 22 en paralelo y ligar runs/baseline a 13; exigir OS confinement y no-bypass G1 por versión CLI o marcar live unsupported. Sin nuevas cuentas/credenciales
rollback_plan: retirar solo los siete borradores propios y restaurar solo este bloque si revisión los rechaza

### LUNA-P34 — Specs de olas3/4

status: needs_review
owner: luna_specs_wave34
scope: docs/specs/17,18,19,20,21,23,24,25,26,27,28 según índice; sin código ni cambios de policy/evaluador
output: once borradores de 11 secciones en los nombres exactos del índice; manifiesto con enforcement, overlay por identidad, userland, verifiers, ledger, evaluación sealed, regla durable, proponente aislado y bucle con flag apagado; solo integración propuesta del panel WP11
verification: lectura de AGENTS.md, WBS, TASK-PLAN, coordinación, índice y diagnóstico; verificadas rutas/símbolos en packages/settings/settings, core/tools, interaction/permission-presets, fs/fs-sandbox, host/local-models, bundle/web-app, core/system-prompt, core/agent, context/agent-instructions, skill/tool-skill, preset/agent-preset-registry, guard/repeat-tool-reminder, guard/timeout-policy, experimental/hook-protocol, subagent providers, experimental/auto-review, session/session-persistence-jsonl, session-query/session-query-sqlite, jobs/jobs-local y workflow/workflow; ninguna suite ejecutada ni validación de producto declarada
dependencies: G2, 15/16 y 22, aislamiento de worktrees, decisión de splits/policy/evaluator sealed y cierre durable de D1 pendientes; HEAD 2b6f6945ab es snapshot parcial; rollback/cierre no acreditados; G3/G4 no satisfechas
residuals: suite22 debe fijar denominator/casos requeridos y scoringVersion; autoridad/registro protegido de actors/verifiers y provenance anti-replay aún no implementados; policy y umbral sealed deben definirse/versionarse antes de una ronda sin filtrar casos; budgets numéricos y retención sealed pendientes de decisión. Esta es revisión documental final: cualquier brecha crítica requiere reasignación explícita del manager, sin ronda automática adicional.



### LUNA-P01 — Specs de fundación y puertas 0–1

status: needs_review
owner: luna_specs_foundation
scope: preparación documental de specs01,02,03,04,05,06,07,08,09,10,29; sin código, cambios de lanes, commits, builds, tests, GPU ni procesos
files_read: planificacion/WBS-v2-harness-de-harnesses.md; planificacion/TASK-PLAN.md; planificacion/COORDINACION-OLAS-2-3.md; docs/specs/00-indice.md; docs/specs/00-estado-actual.md; deepseek-harness/AGENTS.md; deepseek-harness/packages/AGENTS.md; L0 kernel-contracts model-driver.ts, agent-driver.ts y tests/kernel-contracts.spec.ts; tipos LlmAdapter/GenerateOptions/StreamChunk/ToolSchema y símbolos de motores/remoto inspeccionados
output: borradores creados con nombres exactos del índice: 01-base-congelada-y-smoke.md, 02-DEUDA.md, 03-interfaces-del-kernel.md, 04-driver-falso.md, 05-drivers-locales-contrato-y-llamacpp.md, 06-drivers-api-openrouter-deepseek.md, 07-policy-sandbox.md, 08-ledger-de-sesiones-y-auditoria.md, 09-seguridad-modelo-de-amenazas.md, 10-remote-control-tailscale.md y 29-roadmap.md; cada uno tiene exactamente 11 secciones numeradas, estado borrador y aceptación positiva/negativa
findings: 01/03/04 completadas primero; contrato L0 observado conserva ModelDriver id/listModels/stream({model,prompt}) y AgentDriver id/run(task), con cuatro tests estructurales/happy-path. Proposed deltas se distinguen de APIs existentes. 01 exige snapshot revisado por área sin git add -A, home aislado, dump-config con telemetría OFF, inventario sin arranque y llama.cpp real RTX2050/GGUF existente bajo lock; ningún resultado se afirma ejecutado. 04 es solo test y no reemplaza driver nativo. 05–10 describen lifecycle/readback, cost cap, policy por origen, auditoría, amenazas y Remote Control Tailscale con fallos cerrados; 29 referencia WBS/TASK-PLAN sin crear estado paralelo.
verification: comprobación documental de existencia previa ausente y luego 11/11 secciones por archivo; conteos: 01=90, 02=72, 03=93, 04=87, 05=80, 06=78, 07=77, 08=78, 09=77, 10=80, 29=82 líneas. No se ejecutaron tests/builds/smoke/red/GPU. G0/G1 siguen pendientes según LUNA-P0/TASK-PLAN.
dependencies: revisión del manager y del dueño L0 antes de usar 03; G0 y G1 no acreditadas; integrar WP-0.1 y cerrar WP-0.2–0.4 antes de lanes dependientes; policy/ledger/remote requieren revisión por sus owners activos
rollback_plan: retirar únicamente estos once borradores y este bloque propio si revisión los rechaza; no tocar documentación ajena, código, lanes, commits ni estado de paquetes
review_round1: resuelta sin preguntas al usuario. 29 aclara que 02 es registro vivo, no gate, y usa WP-0.1→0.2→0.3→0.4 exactos; 03 alinea stream/listModels/resolveModelInfo/resolveModel con API real, usa GenerateOptions.signal como única señal compuesta con deadline y documenta revisión estática del grafo sin ciclo actual; 01/03/04 añaden checks S01-1..6, C03-1..4 y F04-1..5 que no permiten cerrar G0 con fake solamente. Se actualizaron rutas/símbolos y estado parcial del snapshot con lectura directa al 2026-11-03 en todas las once specs; no se atribuye a sandbox-windows-acl bloqueo de red sin prueba. Conteos tras revisión: 01=91, 02=73, 03=100, 04=89, 05=81, 06=79, 07=80, 08=80, 09=80, 10=81, 29=85 líneas; 11 secciones cada una. Sin tests, builds, motores, red o GPU.
review_round2: spec01 deja revisión técnica por el manager de diff, fuentes/licencias y privacidad; elimina confirmación humana rutinaria para commits locales/reversibles dentro del alcance vigente. Remotos/publicación/destructivos quedan fuera y los controles sandbox/auto-review del entorno siguen vigentes. El implementador LUNA hace smoke en worktree aislado; manager revisa e integra, sin promesa de ejecución o escritura en el árbol fuente principal. Las demás specs no contienen la misma condición de aprobación humana; aprobación/costos en drivers API y aprobación de tools remotas son gates operativos propios, no preguntas rutinarias. Última ronda concluida; sin tests/builds.



