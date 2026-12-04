# Fase 4 — Juez

## PE-4.1 — Prompt y veredicto

**Leer.** 05 §1 a §3.
**Archivos.** `src/evals/judge-prompt.ts` (`JUDGE_PROMPT_VERSION`, `JUDGE_SCHEMA`, `buildJudgeMessages`, `parseVerdict`), prueba.
**Pruebas.** Inyección `</answer><rubric>` en las tres partes; orden; fuente ordenada; límite en bytes con Unicode; JSON con texto alrededor, clave extra, veredicto desconocido y explicación vacía rechazados.
**Commit.** `feat(evals): injection-resistant judge prompt and strict verdicts`

## PE-4.2 — Adaptador loopback

**Leer.** 05 §4.
**Archivos.** `src/hosts/judge-loopback/judge.ts`, `test/evals/judge-loopback.test.ts`, `test/contracts/judge.contract.ts`.
**Pruebas.** Servidor HTTP local en puerto 0: correcto, JSON inválido, cortado, 500, redirección, respuesta excesiva, sin uso, tiempo límite, cancelación. Comprobar cuerpo y ausencia de autorización. Rechazar `0.0.0.0`, `localhost`, `127.0.0.1.evil.com`, usuario en URL, https remoto, ruta y query. La cancelación propaga; el tiempo límite es `transport`.
**Detalle.** Importar `node:http` solo en pruebas. El adaptador hace un intento; el runner decide el reintento.
**Nivel.** N1; N2 solo si se prueba un servidor real, sin decir N3.
**Commit.** `feat(evals): loopback judge adapter`

## PE-4.3 — Calibración

**Leer.** 05 §6.
**Archivos.** `src/evals/calibration.ts`, prueba. Parseo de etiquetas, medidas, registro y validación del registro frente a hashes.
**Pruebas.** Vector; kappa con denominador 0; mínimos; `unknown`; duplicados; etiquetas sin artefacto; registro con otra rúbrica o juez inválido; un etiquetador igual a `judge` o que empiece por `llm` se rechaza (freno simple, no prueba de humanidad).
**Commit.** `feat(evals): judge calibration against human labels`

## PE-4.4 — Integración y dos etapas

**Leer.** 05 §5; 06 §3, §6.
**Archivos.** Editar `ports.ts`, `run-store.ts`, `runner.ts`, `decide.ts`, `eval-config.ts`, `eval-compose.ts`, `eval-main.ts`; pruebas.
**Detalle.** Agregar `resolveJudgement(record: ExecutionRecord): void` a `EvalRunStore`. `--phase judge` exige el mismo contexto de la ejecución; por eso la configuración del juez debe existir desde `execute`. La huella del juez no exige que el servidor esté encendido. `SELF_JUDGE` en configuración. `calibrate` busca artefactos por hash; solo de `dev`, o crea entradas para `judgeIncorrect`. Guarda `calibrations/<digest>.json`. La búsqueda de un registro válido ocurre al informar; `judgeCalibrated` del contexto se fija en `false` al ejecutar y `report` calcula el valor actual sin cambiar el digest original.
**Costo del juez.** Escribir totales en un `judge-costs.jsonl` de la raíz, una línea por llamada, enlazada por hash de clave. Una línea ausente o corrupta ⇒ costo de juez desconocido; nunca se mezcla con producción.
**Pruebas.** Verificador fallido no llama al juez; puntero ausente; reintento único; `judge-pending` hace `incomplete`; fase judge reanudable; resolver dos veces falla; autojuez rechazado; calibración válida/inválida cambia `provisional`; dos etapas sin cargar ambos dobles a la vez.
**Commit.** `feat(evals): two-stage judged evaluation`
