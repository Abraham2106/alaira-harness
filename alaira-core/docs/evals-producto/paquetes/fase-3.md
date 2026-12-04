# Fase 3 — Ejecución

## PE-3.1 — Artefacto y registro

**Leer.** 06 §1, §4; 02 §3; `src/tasks/campaign-evidence.ts`; `test/contracts/doubles.ts` y `stores.contract.test.ts`.
**Archivos.** Editar `src/hosts/dsh-sdk/evaluator.ts` (solo el callback); crear `src/evals/run-store.ts` (`SqliteEvalRunStore`, `FileArtifactStore`), `test/evals/run-store.test.ts`, `test/contracts/eval-store.contract.ts` con dobles en `test/evals/doubles.ts`.
**Pruebas.** Callback una vez, copia independiente, nunca con error previo; texto y archivos; callback que lanza conserva costo y limpia; `fingerprint` igual. Registro: reserva, liquidación única, reapertura solo de `infra_error`, abandono contado, contexto distinto rechazado, persistencia tras cerrar, fila corrupta rechazada, base ajena rechazada, enlace simbólico rechazado (omitir con motivo si Windows no permite crearlo). Artefacto manipulado rechazado.
**Detalle.** `reopen` incrementa `abandoned` y vuelve a estado sin reserva (borrar fila perdería el contador: conservarla y permitir `reserve` de una fila reabierta; añadir el estado `reopened` al `CHECK`). Una fila liquidada no puede reservarse.
**Commit.** `feat(evals): host-only artifact capture and durable run store`

## PE-3.2 — Runner

**Leer.** 06 §2; 03 §2; 02 §4.
**Archivos.** `src/evals/runner.ts`, `test/evals/runner.test.ts`.
**Alcance.** Fases `execute` y `all` sin juez; si un caso exige juez y no hay `deps.judge`, se liquida `unknown`/`judge-pending`. La fase `judge` lanza `JUDGE_NOT_CONFIGURED` hasta PE-4.4.
**Pruebas.** Orden observado `reserve → evaluate → settle`; petición solo con campos admitidos; patches iguales en todas; cortes antes de reservar, después de reservar, después de evaluar y después de liquidar: al reanudar, cada clave liquidada una vez y abandonos contados; cancelación no se registra; error con y sin costo; `infra_error` reabierto una vez; `test` contado una vez; `onlySmoke` con `test` rechazado; `wallMs` con `steppingClock`.
**Commit.** `feat(evals): resumable product evaluation runner`

## PE-3.3 — Decisión, informe y CLI

**Leer.** 03 §6; 06 §5 a §7; `src/launcher/main.ts`, `config.ts`, `compose.ts`.
**Archivos.** `src/evals/decide.ts`, `report.ts`; `src/launcher/eval-config.ts`, `eval-compose.ts`, `eval-main.ts`; editar `main.ts` (solo delegación); pruebas `test/evals/decide.test.ts`, `report.test.ts`, `test/launcher/eval.test.ts`.
**Detalle.**
- `evalMain(argv): Promise<LauncherOutput>`; `bin/alaira.ts` no cambia.
- En esta ficha se implementan `validate`, `run` y `report`; los demás devuelven uso.
- Con `gpu`, tomar bloqueo durante la ejecución y soltarlo en `finally`.
- `DshSdkTaskEvaluator` con `launch.patches = host.patches`, `workRoot` bajo la raíz, `noDelegationPatch` igual que `compose.ts`.
- Perfil: copiar sus archivos regulares a un directorio de la corrida, calcular `profileDigest`, `writeProfilePatch`. En reanudación, reutilizar si el digest coincide. Sin perfil: digest de objeto vacío.
- `compose` admite costuras de prueba como `CampaignRunSeams` (evaluador, reloj, juez).
- `subjectDigest` se rellena con 64 ceros y etiqueta `unbound` en el informe hasta PE-5.1; así no puede emitirse recibo.

**Pruebas.** Orden de estados y cada razón; empates e incomparables; `test` no contiene ids, checks ni explicaciones; Markdown escapado; misma entrada ⇒ mismos bytes; errores de configuración y códigos de salida; corrida con runtime guionizado en proceso aparte y reanudación; bloqueo ocupado; comandos anteriores intactos. El runtime guionizado existente espera `alaira-profile-v0`: crear otro para producto, no modificarlo.
**Aceptación.** `alaira eval run` + `report` funciona con runtime guionizado, N1/N2 según corresponda.
**Commit.** `feat(evals): floor decisions, reports and eval commands`

## PE-3.4 — Diagnóstico

**Leer.** 03 §7.
**Archivos.** `src/evals/diagnosis.ts`, prueba; comando `diagnose`.
**Salida.** Grupos por familia, categoría, razón y checks, de mayor a menor; casos que empeoran frente a un `--previous-run <runId>` opcional; plantilla de hipótesis; `shouldEscalate`.
**Pruebas.** Cuatro vectores; orden determinista; rechaza `test`; detecta mejoras y regresiones; no escribe perfiles.
**Commit.** `feat(evals): failure diagnosis before model escalation`
