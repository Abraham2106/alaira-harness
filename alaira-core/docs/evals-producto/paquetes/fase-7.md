# Fase 7 — Drift

## PE-7.1 — Estadística

**Leer.** 08 §2, §4.
**Archivos.** `src/evals/drift.ts` (`assessDrift(history, point)`), prueba.
**Pruebas.** Vector con 13/20 y 12/20; umbral 0,630782 ± 1e-6; menos de 14; muestra menor que 10; historia perfecta; orden; duplicado de fecha rechazado; juez distinto reinicia; modelo distinto no reinicia `canary`; `unknown-high`; puntos posteriores ignorados.
**Commit.** `feat(evals): nightly drift detection`

## PE-7.2 — Buzón

**Leer.** 08 §3, §5.
**Archivos.** `src/evals/live-inbox.ts`, `test/evals/live-inbox.test.ts`, solo fixtures sintéticas.
**Detalle.** `JsonlLiveInbox implements LiveSampleSource`; funciones puras de detección y selección en `src/evals/live-policy.ts` (domain). Una línea inválida se rechaza y se cuenta; no se muestra. `purgeExpired` exige directorio absoluto y solo toca `live-AAAA-MM-DD.jsonl`.
**Pruebas.** Consentimiento falso/ausente; cada detector; límite; selección independiente del orden; retención con enlaces simbólicos y archivos ajenos intactos; mensajes sin texto de la muestra. Documentar falsos negativos conocidos.
**Commit.** `feat(evals): consent-only live sample inbox`

## PE-7.3 — Comando

**Leer.** 08 completo; 06 §6.
**Archivos.** Comando `drift`, almacén `src/evals/drift-store.ts` (`drift.sqlite`) con el mismo patrón de PE-3.1, informe diario, pruebas e instrucciones para el Programador de tareas de Windows (no crear la tarea).
**Detalle.** `--series canary|live`. `canary` toma una corrida smoke terminada de la fecha (`--run <runId>`); `live` usa el buzón y el juez. Ejecutar dos veces la misma fecha con igual digest no duplica; con distinto digest rechaza. `live` exige en configuración `live: { consentRecorded: true, inboxDirectory }`; es declaración del operador, no prueba.
**Aceptación.** Historia sintética de 14 noches y caída plantada produce alerta una vez (N1). Sin OD-4, `live` no toca datos reales.
**Exportador de DSH.** Fuera de este repositorio. Requiere su propia decisión y debe usar la API de sesiones de DSH, no leer archivos `.zstd` directamente.
**Commit.** `feat(evals): drift command and nightly report`
