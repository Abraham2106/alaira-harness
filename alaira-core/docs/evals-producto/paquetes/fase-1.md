# Fase 1 — Dominio

Puerta común: [10 §2](../10-verificacion.md). Pruebas en `test/evals/`.

## PE-1.1 — Tipos, puertos, esquemas y capas

**Leer.** 02 completo; `src/schema.ts`; `src/launcher/config.ts` como ejemplo de esquema.
**Archivos.** Crear `src/evals/types.ts`, `ports.ts`, `schemas.ts`, `test/evals/schemas.test.ts`; editar `architecture.json`.
**Pasos.**
1. Copiar literalmente los bloques `// archivo:` de 02.
2. Implementar `parseCaseMeta(raw)`, `parsePolicy(raw)`, `parseVariant(raw)`: cada una recibe un valor ya leído de JSON.
3. Rangos: pisos y tasas en [0,1]; repeticiones enteras ≥ 1; `smokeMinPassed` entero ≥ 1; familias sin repetir; tarifas finitas ≥ 0; moneda `^[A-Z]{3}$`; `asOf` con formato `AAAA-MM-DD` real; `key` `^[a-z0-9][a-z0-9-]{0,63}$`; `perHour` y `currency` van juntos o ninguno; puntero `""` no permitido y, si existe, empieza por `/`.
4. Agregar las capas de 02 §1. Aunque `runner.ts` no exista aún, las entradas exactas pueden declararse.

**Pruebas.** Válidos (los JSON de 04 §3 y §6); clave desconocida; cada rango; opcional ausente no aparece como `undefined`; `pricing` con `kind` desconocido.
**Aceptación.** Puerta en verde; `check-architecture` sin excepciones.
**Commit.** `feat(evals): domain types, ports and input schemas`

## PE-1.2 — Estadística y pisos

**Leer.** 03 §1, §3, §4.
**Archivos.** `src/evals/stats.ts` (`wilsonInterval`, `scoreGroup`), `src/evals/floor.ts` (`requiredFloor`, `isFloorAttainable`, `meetsFloor`), `test/evals/stats.test.ts`, `floor.test.ts`.
**Contrato de `scoreGroup`.** `scoreGroup(records, planned)` con `planned: readonly { caseKey: string, repetitions: number }[]` y `caseKey = taskId@taskVersion`. Usa repeticiones planificadas como denominador; lo ausente no suma. Un registro fuera del plan lanza.
**Pruebas.** Todos los vectores; n = 0; tasa fuera de rango lanza; 0,90 con 34/35 casos; modo `point`; repeticiones 1/2 y 2/2 ⇒ 0,75 con n = 2.
**Commit.** `feat(evals): accuracy floors with Wilson intervals`

## PE-1.3 — Costo por tarea completada

**Leer.** 03 §5.
**Archivos.** `src/evals/cost.ts`, `test/evals/cost.test.ts`.
**Firma.** `summarizeCost(records, plannedExecutions, pricing)`.
**Pruebas.** Dos vectores; fallos pagan; cero aciertos ⇒ `null`; costo incompleto, abandono, ejecución faltante y `usage` ausente en API ⇒ incompleto; local sin tarifa ⇒ segundos; suma no finita lanza; objeto congelado.
**Commit.** `feat(evals): cost per completed task`

## PE-1.4 — Clasificación y puntero

**Leer.** 03 §2; `src/tasks/verifier-child-runner.ts`; `DshSdkEvaluationError`.
**Archivos.** `src/evals/classify.ts`, `pointer.ts`, pruebas.
**Detalle.** Recorrer `cause` con tope de 8 y protección contra ciclos. Puntero: `~1` = `/`, `~0` = `~`; índices de arreglo sin ceros a la izquierda; solo propiedades propias (`__proto__` heredada ⇒ `undefined`).
**Pruebas.** Cada fila 1–8; errores anidados; `AbortError` del operador no se confunde con `TimeoutError`; punteros normales, escapados, ausentes y hostiles; dos casos de integración con `evaluateTaskInVerifierChild` (JSON inválido real e hijo inexistente).
**Nota.** La señal del evaluador combina operador y tiempo; el runner comprueba `authority.signal.aborted` antes de clasificar.
**Commit.** `feat(evals): classify outcomes without hiding failures`
