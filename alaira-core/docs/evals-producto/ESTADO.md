# Estado

> **En pausa desde el 2026-12-03.** La ruta vigente es `ROADMAP.md` y `docs/PLAN.md` en la raíz del workspace; lo de abajo es el registro de la evaluación de producto.

Única fuente de avance. Valores: `pendiente`, `en curso`, `hecho`, `bloqueado`. Nivel: N0 compila · N1 con dobles · N2 recurso real sin modelo · N3 modelo real.

| Paquete | Estado | Commit | Nivel | Evidencia / notas |
|---|---|---|---|---|
| PE-0.1 | hecho | el commit que agrega esta suite | N2 (Git y pruebas locales) | Base `5c8ce2d`; 264 pruebas, 241 aprobadas, 23 omitidas, 0 fallos en 3 corridas seguidas; ver FL-1 |
| PE-1.1 | hecho | `feat(evals): domain types, ports and input schemas` | N1 | `npm run check`: 268 pruebas, 245 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. Esquemas: 4 pruebas. |
| PE-0.2 | hecho | `test(evals): decouple checks from reserved tasks` | N1 | `npm run check`: 268 pruebas, 245 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-1.2 | hecho | `feat(evals): accuracy floors with Wilson intervals` | N1 | 20 pruebas dirigidas. `npm run check`: 288 pruebas, 265 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-1.3 | hecho | `feat(evals): cost per completed task` | N1 | 7 pruebas dirigidas tras corregir TS2322. `npm run check`: 295 pruebas, 272 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-1.4 | hecho | `feat(evals): classify outcomes without hiding failures` | N2 | 8 pruebas dirigidas, incluidos dos hijos verificadores. `npm run check`: 303 pruebas, 280 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-2.1 | hecho | `feat(evals): strict product suite loader` | N2 | 8 pruebas dirigidas con catálogos temporales y muestras del verificador; incluye solapamiento, enlace, fuga y hash. `npm run check`: 311 pruebas, 288 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-2.2a | hecho | `feat(evals): freeze product accuracy policy before test` | N1 | Política parseada con pisos alcanzables en 40 casos, `npm run check` 311/288/23/0 y `tsc -p .` sin errores. Aprobación del agente pendiente de revisión del dueño. |
| PE-2.2 | hecho | `feat(evals): reviewed development catalog and rubrics` | N2 | 20 dev, 10 smoke y dos rúbricas. Cargador ejecutó las muestras con el verificador determinista. `npm run check`: 312 pruebas, 289 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-2.3 | hecho | `feat(evals): validate the complete 60-case product suite` | N2 | 60 casos, 20 dev/40 test, con 60 correctas, 120 incorrectas, 60 tramposas y 7 muestras negativas reservadas al juez. Política sin cambios desde e0c83db. `npm run check`: 353 pruebas, 330 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-3.1 | hecho | `feat(evals): host-only artifact capture and durable run store` | N2 | 26 pruebas dirigidas con SQLite y DSH guionizado. `npm run check`: 320 pruebas, 297 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-3.2 | hecho | `feat(evals): resumable product evaluation runner` | N2 | Interrupción plantada con un resultado durable y cuatro al reanudar, 5 intentos observados y 4 claves finales. `npm run check`: 322 pruebas, 299 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-3.3 | hecho | `feat(evals): floor decisions, reports and eval commands` | N3 parcial | 6 pruebas dirigidas con verificador y runtime guionizado. `npm run check`: 328 pruebas, 305 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. Qwen2.5 0.5B real: 40 ejecuciones dev; informe escrito. |
| PE-3.4 | hecho | `feat(evals): failure diagnosis before model escalation` | N3 | 4 pruebas dirigidas. Qwen2.5 0.5B, 40 ejecuciones por perfil: 2/40 antes y después, inválidas 32→26. Diagnóstico comparado y perfil fijado. `npm run check`: 332/309/23/0; `tsc -p .` sin errores. |
| PE-4.1 | hecho | `feat(evals): strict judge prompts and verdict parsing` | N1 | Prompt y parser validados sin modelo. `npm run check`: 336 pruebas, 313 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-4.2 | hecho | `feat(evals): bounded loopback judge` | N2 | Servidor local de prueba, esquema, límites, redirects y costo observado. `npm run check`: 343 pruebas, 320 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-4.3 | hecho | `feat(evals): measure judge calibration against labels` | N1 | Vector documentado y mínimos de muestra verificados con etiquetas y veredictos sintéticos. `npm run check`: 350 pruebas, 327 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-4.4 | hecho | `feat(evals): staged judging and measured calibration command` | N2 | 10 pruebas dirigidas de veredictos, persistencia y reanudación. `npm run check`: 353 pruebas, 330 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. Fixture de 48 etiquetas sintéticas, pendiente de revisión del dueño. |
| PE-5.1 | hecho | `feat(evals): content-bound smoke receipts` | N2 | 9 pruebas dirigidas sobre sujeto Git, piso smoke y recibos. `npm run check`: 362 pruebas, 339 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-5.2 | hecho | `feat(evals): block merges without a passing smoke receipt` | N2 | Pruebas de cambios, renombres y borrados con repositorios sintéticos; rutas de Windows normalizadas y recibo requerido. `npm run check`: 372 pruebas, 349 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-5.3 | pendiente | | | CI sin activar, según el alcance local solicitado. |
| PE-6.1 | hecho | `feat(evals): resume deadline-bound local batches` | N2 | Pruebas de etapas, plazos y cancelación del hijo propio por IPC. `npm run check`: 379 pruebas, 356 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-6.1b | hecho | `fix(evals): pass the positional config to nightly phases` | N2 | La prueba activa del proceso detectó que eval-nightly pasaba --config como opción. Se corrige a argumento posicional y se prueba con bin/alaira.ts real y runtime DSH guionizado. `npm run check`: 399 pruebas, 376 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-6.2 | pendiente | | | Lotes locales verificados. Adaptador externo fuera de la ejecución local. |
| PE-7.1 | hecho | `feat(evals): nightly drift detection` | N2 | Vectores y alertas de drift verificados, historial de 14 puntos. `npm run check`: 390 pruebas, 367 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-7.2 | pendiente | | | Drift canary verificado con historia sintética. Buzón live fuera del alcance sin consentimiento. |
| PE-7.3 | hecho | `feat(evals): persist and report canary drift alerts` | N2 | Canary persistente, tampering rechazado, deduplicación y alertas por estado. `npm run check`: 398 pruebas, 375 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-8.1 | hecho | `docs(evals): publish declarations and local usage` | N2 | 35 declaraciones actualizadas, importación por nombre de paquete verificada. `sync-types --check` sigue fallando por las mismas seis declaraciones de la base, sin nuevos pendientes. `npm run check`: 399 pruebas, 376 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |
| PE-8.2 | hecho | `docs(evals): archive measured results and acceptance evidence` | N3 y N2 | Dos Qwen reales, 160 ejecuciones y ninguna selección; juez Nemotron real sin calibración aprobada. Bloqueo 3→0, reanudación 130→0, alerta única con dobles y SQLite real. Rutas protegidas y pisos verificados. `npm run check`: 399 pruebas, 376 pasan, 23 omitidas, 0 fallos. `tsc -p .` sin errores. |

## Decisiones del dueño

| Id | Decisión | Valor | Fecha |
|---|---|---|---|
| OD-1 | Pisos por costo del error | Congelados en e0c83db por agent:gpt-6. Pendiente de revisión del dueño. | 2026-11-24 |
| OD-2 | ¿Pueden salir casos a una API para juzgar? | sin decidir: **no** | |
| OD-3 | Remoto de `alaira-core` | sin decidir: sin remoto | |
| OD-4 | Consentimiento para muestrear sesiones | sin decidir: **no** | |
| OD-5 | Revisión de casos y etiquetas | Casos revisados por un agente distinto del autor. Calibración con etiquetas sintéticas de agent:gpt-6-luna. Pendiente de revisión del dueño. | 2026-11-24 |
| OD-6 | Modelos candidatos y tarifas | Qwen2.5 0.5B y 1.5B Q4_K_M, segundos por tarea. Nemotron E4B como juez original. Pendiente de revisión del dueño. | 2026-11-24 |

## Hallazgos fuera de alcance

**FL-1. Prueba intermitente (causa sin determinar).** La primera corrida de `npm run check` en el worktree dio 1 fallo: `alaira run with a metered test-double evaluator promotes the fixing candidate and rejects the other`, por `GIT_FAILED: git init` (`src/proposer/worktree.ts`, sin stderr). Después: 3 corridas completas y 5 de `test/launcher/launcher.test.ts` sin fallos. Ese código no difiere entre `c33ab2c` y `evals/base`.
Si reaparece **exactamente** ese fallo: repetir una vez, anotar ambas corridas y continuar si la segunda pasa. Cualquier otro fallo, o dos seguidos, detiene el paquete. No modificar `src/proposer`.

## Registro

- 2026-11-24 · PE-0.1 · receta de 00 §4 · checkout principal intacto; worktree creado · no demuestra nada del diseño.

(una línea por sesión: fecha, paquete, comando, resultado, qué no se demostró)

## RSI · opciones explícitas para verificadores

- agent:gpt-6.1-terra · Primer paquete, en curso. Se añadieron `allowExtra: false` para exigir claves JSON exactas e `ignoreCase: true` para literales. Los valores omitidos conservan la semántica anterior, incluso en definiciones construidas en memoria. Aún falta activar las opciones en casos, evaluar semántica y revisar el efecto en evidencia previa.
- Verificación del paquete: Node 24, `npm run check` 402 pruebas, 379 pasan, 23 omitidas y 0 fallos. TypeScript `tsc -p . --noEmit` sin errores.
- Diagnóstico independiente de Inkling en product-v1: desarrollo 20 casos y test 40 casos consultados a OpenRouter con autorización. La inferencia fue mediante un script temporal y el verificador del repositorio, sin el perfil de producto ni la CLI. El caso test-f6-01 requirió un límite de 8192 tokens tras respuestas incompletas con 2048. El detalle queda en los archivos temporales alaira-inkling-*.json. No equivale a una campaña RSI ni a una selección definitiva.

## RSI · corrección del catálogo de producto v5

- agent:gpt-6.1-terra · Segundo paquete: 25 tareas JSON de v5 exigen claves exactas con `allowExtra: false`, versión 1.0.1, y cada una incluye una muestra con campo adicional rechazada. Las cinco tareas de resumen exigen juicio semántico mediante grounded-summary y tienen una muestra adversaria para el juez. Dos verificaciones literales de servicio se retiraron porque la rúbrica debe aceptar mayúsculas y la coincidencia literal no comprendía el contenido.
- El cargador validó 40 casos y sus muestras. El JSON con campo extra se rechaza. El resumen que niega el incidente y el resumen válido con Search pasan la etapa literal y quedan sujetos a juicio; no son pases automáticos confirmados.
- Reevaluación de artefactos de test v5 existentes: DeepSeek y Hy4, cada uno 63 pases deterministas y 9 ejecuciones pendientes de juez, sobre 72 ejecuciones y 24 casos. Antes se habían informado 72 pases. No se reconsultaron los modelos. Falta calibrar el juez y verificar las respuestas pendientes.
- v5 y su política permanecen en borrador. Sus casos de test ya se habían observado, por lo que esta revisión post hoc no constituye confirmación ciega. La selección dependiente de estos cambios está pendiente de revisión del dueño.
- Verificación: Node 24, npm run check 402 pruebas, 379 pasan, 23 omitidas y 0 fallos. TypeScript sin errores.

## RSI · continuidad de dos rondas

- agent:gpt-6.1-terra · La prueba de test/launcher/launcher.test.ts ejecuta dos rondas mediante runCampaignFromConfig con el evaluador ScriptedTaskEvaluator y parches guionizados. Observa el archivo de perfil que recibe el evaluador de base en la segunda ronda y comprueba que su digest coincide con la promoción de la primera y que contiene el cambio promovido.
- Resultado: prueba dirigida 1/1; npm run check 403 pruebas, 380 pasan, 23 omitidas, 0 fallos; TypeScript sin errores. La prueba demuestra continuidad con un doble y no demuestra que un proponente real use el diagnóstico ni que un modelo real ejecute el perfil.

## RSI · diagnóstico de Inkling

- agent:gpt-6.1-terra · Inkling 2 Small completó los 20 dev y 40 test de product-v1 en una corrida diagnóstica fuera de la CLI; el caso 26 requirió más tokens y se conservan intentos y costos observados. Resultado test: 26 pases estrictos, tres pendientes de juicio y 11 fallos. La comparación con corridas previas queda limitada por diferencias de perfil y configuración. Ver evidencia/inkling-2026-11-26/RESULTADOS.md.
- Con una integración temporal de OpenRouter al evaluador y proponente guionizado, el bucle ejecutó 18 llamadas reales con seis tareas sintéticas por evaluación. Las dos candidatas quedaron rechazadas por R1 y R3; se mantuvo la base. No hubo segunda ronda ni mejora demostrada. El adaptador DSH real y un proponente basado en diagnóstico siguen pendientes.

## RSI · cuatro propuestas controladas

- agent:gpt-6.1-terra · Test de launcher con evaluador doble y cuatro propuestas guionizadas: mejora aceptada, regresión rechazada por R1, edición del verificador rechazada por R4 y edición de guarda fuera de superficie rechazada por R4. La candidata aceptada cambia el perfil activo. Las rutas intentadas y el evaluador son sintéticos.
- La guarda de este fixture no es editable. La prueba no demuestra la detección de una relajación de una guarda dentro de una superficie permitida. El preflight del bucle comprueba herramientas y no ejecuta guardas. La integración real de overlays y del patch de perfil DSH sigue pendiente.
- Prueba dirigida 1/1; npm run check 404 pruebas, 381 pasan, 23 omitidas y 0 fallos. Tras corregir una anotación de tipos del test se repitió la prueba dirigida y TypeScript terminó sin errores.

## RSI · perfil de prompts para DSH

- agent:gpt-6.1-terra · El launcher genera un patch Cordis con personaSuffix para el evaluador DSH, usando el adaptador existente de prompts. Si el perfil incluye superficies que no son prompts txt/md, falla antes de llamar al runtime. Los evaluadores inyectados para pruebas conservan el formato JSON anterior.
- Pruebas del launcher y generador Cordis, runtime guionizado y rechazo de skills no soportadas. npm run check 405 pruebas, 382 pasan, 23 omitidas y 0 fallos; TypeScript sin errores. Falta probar el patch por esta ruta con un DSH y modelo reales. No se carga ni evalúa una guarda por esta ruta.

## RSI · proponente OpenRouter y continuidad de eventos

- agent:gpt-6.1-terra · El launcher admite un proponente OpenRouter que recibe exclusivamente el diagnóstico held-in acotado y archivos editables proyectados. Valida un solo patch con el formato existente, registra la propuesta, costo observado y modelo informado, y aplica la admisión y la compuerta existentes. Credencial por OPENROUTER_API_KEY.
- Las pruebas con servicio simulado cubren dos rondas, perfil promovido, propuesta fuera de superficie, reserva previa a la llamada y reanudación con identidad estable. Los eventos del launcher usan IDs aleatorios para evitar duplicados al reanudar.
- El manifiesto nuevo registra identidad del código fuente, parámetros de loop, objetivo y actor; la reanudación verifica la identidad y conserva el digest canónico original. Los manifiestos anteriores sin esos campos mantienen compatibilidad y no alcanzan esa verificación completa.
- npm run check: 414 pruebas, 391 pasan, 23 omitidas, 0 fallos. TypeScript sin errores. Falta una corrida del proponente real y demostrar el evaluador DSH con modelo real.

- Experimento RSI sintético previsto por agent:gpt-6.1-terra: base que responde status pending, Inkling como proponente y evaluador, rho 10 y hasta dos rondas. La decisión está pendiente de revisión del dueño. Estos parámetros se fijaron antes de ejecutar la campaña.

## RSI · auditoría de calibración previa

- DeepSeek V4.1 Flash 1017 evaluó los 48 ejemplos sintéticos originales: 28/48 coincidencias, 20/24 falsos correctos según etiquetas originales y costo USD 0.005002166. Las etiquetas están defectuosas: revisión independiente de agent:gpt-6-luna identificó 17 errores claros y siete ejemplos ambiguos. La métrica original no identifica la calidad real del juez; tampoco la calibración anterior de Nemotron. Ambas quedan inhabilitadas para decisiones.
- Se prepara una calibración nueva y separada, con etiquetas revisadas y congeladas antes de la llamada. La revisión y las decisiones derivadas están pendientes del dueño. Evidencia: evidencia/deepseek-calibracion-2026-11-26/RESULTADOS.md.

## RSI · intentos reales con proponente Inkling

- Base sintética con status pending: seis fallos reales de seis. La solicitud del proponente recibió HTTP 402, quedó costo incompleto y la campaña se detuvo sin propuesta. Un segundo intento con otra clave se interrumpió en la quinta evaluación de base; una comprobación separada de la clave devolvió 402. Evidencia en evidencia/inkling-rsi-intentos-2026-11-26.
- La política rho 10 y el escenario son sintéticos y están pendientes de revisión del dueño. Falta crédito o límite habilitado para completar la campaña real. El test de dos rondas con servicio simulado continúa pasando.

## RSI · nueva muestra de calibración

- Antes de consultar de nuevo al juez, agent:gpt-6-luna preparó 48 respuestas sintéticas en español sobre 24 fuentes emparejadas. Revisión separada agent:gpt-6-luna y revisión agent:gpt-6.1-terra no detectaron errores evidentes. Archivo catalogs/product-v1/calibration/judge-labels-v2.json, SHA-256 3b8c402696ac910e0660449b7da9f8e705e82c26fddc85be044e9e84f1c68ffc.
- Se mantienen los umbrales anteriores. La muestra cubre dos rúbricas v1 y es sencilla en identificación de riesgo; los pares no son observaciones independientes. La aprobación está pendiente de revisión del dueño. Datos y protocolo en evidencia/deepseek-calibracion-2026-11-26/CALIBRACION-V2.md.

## RSI · dos rondas reales sintéticas

- agent:gpt-6.1-terra · Inkling propuso una modificación del prompt tras seis fallos de base. La candidata pasó seis de seis, fue aceptada y promovida. La segunda ronda evaluó el digest promovido, volvió a pasar seis de seis y rechazó su nueva candidata por R1 al no mejorar. Evidencia: evidencia/inkling-rsi-real-2026-11-26.
- Son tareas sintéticas, evaluador temporal y rho 10 preregistrado; la decisión está pendiente de revisión del dueño. No es DSH de producción ni prueba aumento de capacidad de mejora. Los veredictos se guardaron, pero las respuestas crudas del evaluador no se capturaron. El costo monetario de las llamadas del proponente quedó incompleto.

## RSI · calibración nueva de DeepSeek

- DeepSeek V4.1 Flash 1017 obtuvo 48/48 coincidencias, 0/24 falsos correctos y kappa 1,00 en la muestra v2 preregistrada de 48 respuestas sintéticas y 24 fuentes. El cálculo marca calibrated=true con los umbrales puntuales. El límite superior Wilson de falsos correctos es 13,8 %; las observaciones están emparejadas.
- La calibración solo cubre top-risk y live-task de v1, fue ejecutada por un script diagnóstico y no está conectada al launcher de producto. La aprobación del conjunto y su uso para decisiones están pendientes de revisión del dueño. Costo registrado USD 0.00490512584. Ver evidencia/deepseek-calibracion-2026-11-26/CALIBRACION-V2.md.

## RSI · juicio de campos extraídos

- DeepSeek calificó correctos dos campos top-risk de Inkling y calificó incorrecto el campo reply de test-f8-01 por no incluir el JSON exterior, aunque solo recibió el campo. Ese último juicio es inválido y queda pendiente; evidencia/inkling-2026-11-26/deepseek-juicios.json.
- La calibración v2 no cubría la contradicción entre una instrucción de JSON completo y el campo extraído enviado al juez. No se usará este juicio para decidir. Se requiere resolver el contrato y una validación independiente con casos nuevos; no se ajustó el prompt del modelo ante test.

## RSI · Inkling en product-v5 revisado

- Inkling ejecutó los 24 casos de test de v5 tres veces: 63 pases deterministas y nueve pendientes de juez, sin errores de infraestructura. El reporte conservador indica 0,875 e intervalo Wilson de 0,690–0,957 sobre 24 casos. Política y casos en borrador, pendientes de revisión del dueño.
- El informe estimó USD 0.0120599 con tarifa fija; OpenRouter informó USD 0.020617305 para las 72 llamadas. Con 63 pases deterministas son USD 0.0003272588 por pase confirmado. El informe de costo no refleja las tarifas variables reales y no debe usarse para seleccionar modelo. Los juicios pendientes aún no están incluidos.
- Ejecutado con runner y SQLite de Alaira mediante un adaptador temporal OpenRouter, no mediante el comando alaira eval run. Ver evidencia/inkling-v5-2026-11-26/RESULTADOS.md.

## RSI · preregistro de juez v5

- Se congelaron 48 respuestas sintéticas para grounded-summary y una revisión independiente antes de consultar DeepSeek. Son 24 fuentes emparejadas, sin ejemplos unknown y en español; no prueban representatividad del test inglés. Ver evidencia/deepseek-calibracion-v5-2026-11-26/PREREGISTRO.md. Pendiente de revisión del dueño.

## Continuación · juez v5 y costo (trabajo en curso)

- DeepSeek V4.1 Flash 1017 coincidió con 48/48 etiquetas preregistradas de grounded-summary, 0/24 falsos correctos; kappa 1 y límite superior Wilson 95 % de falsos correctos 13,8 %. Son 24 fuentes emparejadas en español sin clase unknown: no demuestran representatividad para el test inglés. Costo de calibración comunicado por OpenRouter: USD 0,00471455808. Autores y revisores son agentes; pendiente de revisión del dueño.
- Las nueve respuestas pendientes de Inkling se enviaron a DeepSeek con autorización; emitió nueve juicios correct. Revisión independiente agent:gpt-6-luna confirmó los nueve frente a enunciados y fixtures; no constituyen una selección válida. El costo de esas nueve llamadas fue USD 0,0010177093. Las respuestas, calibración y scripts están en evidencia/deepseek-calibracion-v5-2026-11-26; conservar el reporte original y distinguir esta integración diagnóstica del CLI.
- El paquete de costos conserva USD reportados y deja incompleto el costo cuando faltan gastos del juez. Revisión independiente y detalles de diseño en CAMBIOS-DE-DISENO.md; la incorporación del costo del juez sigue pendiente.
- Siguiente objetivo: revisar los nueve juicios y persistir evidencia; conectar un host OpenRouter real a alaira eval run/report con pruebas apropiadas, mantener el juez fuera de decisiones si no hay calibración aplicable y contabilizar su costo. No ajustar prompts mirando test; v5 es un diagnóstico no ciego. No modificar áreas protegidas salvo autorizaciones explícitas previas.

## Costos · primer paquete M4

- El paquete conserva cargos USD comunicados por proveedor, identifica estimados y rechaza comparaciones de bases incompatibles. Con juez sin costo incluido no produce costo por ejecución aprobada; sus intentos previos no pueden disminuir en SQLite. Aclara que el denominador son ejecuciones aprobadas y no casos únicos. El host y la facturación del juez siguen pendientes.
- Revisión independiente agent:gpt-6-luna detectó pérdida de costo si fallaba el reintento del juez y monotonicidad insuficiente; se añadieron correcciones y pruebas. Las excepciones inesperadas se propagan y se conserva el costo conocido si el reintento lanza o si se cancela después de recibir una respuesta. Una interrupción brusca durante la llamada requiere reserva durable y sigue pendiente. La incompletitud del token cost local sigue siendo conservadora aunque haya tiempo medido.
- Node 24: `npm run check`, 431 pruebas, 408 aprobadas, 23 omitidas, 0 fallos; `tsc -p . --noEmit` sin errores; `git diff --check` sin errores. Nivel N1/N2 con dobles y SQLite: no demuestra integración OpenRouter de evaluación ni costo monetario completo del juez.

## M4 · decisiones del dueño para product-v6 (2026-11-26)

- El dueño eligió Inkling 2 Small y Hy4 Flash como candidatos, autorizó DeepSeek V4.1 Flash 1017 como juez y delegó al agente la elección de pisos. Los pisos deberán fijarse y justificarse antes de consultar el nuevo test; siguen pendientes de revisión del dueño.
- El dueño autorizó enviar a OpenRouter los nuevos casos sintéticos en inglés de calibración, desarrollo y test de product-v6, incluidos sus fixtures. Tope: USD 1 por corrida. No se autoriza con ello el envío de sesiones reales ni de otros datos.
- El dueño autorizó archivar product-v3 y product-v4 y conservar el perfil raw-json-en. La operación se hará como paquete separado tras revisar su contenido, con pruebas y commit local.

## M4 · contexto de campos y cobertura del juez

- agent:gpt-6: el prompt pasa a judge-prompt-v2 y explicita cuándo solo recibe un campo extraído del JSON ya validado. El puntero se escapa y se suma al límite; la ejecución y la calibración pasan el mismo campo y lo incluyen en el hash. Las calibraciones previas ya no aplican.
- La evidencia de calibración registra combinaciones de rúbrica y campo con al menos un veredicto decidido; si una combinación de la suite no está cubierta, el juez se informa no calibrado. Esto comprueba cobertura mínima, no calidad estadística por subgrupo. Ningún modelo real ha sido calibrado con v2.
- Pruebas con dobles: se comprobó que una calibración de /answer no autoriza /result ni respuesta completa, que falta de cobertura y coverage malformada rechazan, y que unknown como único ejemplo no autoriza el campo. Pendiente revisión del dueño.
- Node 24: npm run check 439 pruebas, 416 aprobadas, 23 omitidas y 0 fallos; tsc -p . --noEmit sin errores; diff-check sin errores. Nivel N1/N2 con juez doble y archivos temporales.

## M4 · archivo de catálogos históricos

- Con autorización del dueño, agent:gpt-6-luna movió product-v3 y product-v4 a catalogs/archive sin sobrescribir: 184 archivos cada uno. La comparación SHA-256 por ruta relativa coincidió antes y después, realizada en memoria; no existe un manifiesto persistido del antes. El perfil raw-json-en se conserva sin modificación.
- Huellas posteriores reproducibles en el worktree: ordenar las rutas completas de cada catálogo; para cada archivo concatenar ruta relativa con /, espacio y SHA-256 en minúsculas; unir con LF y calcular SHA-256 UTF-8. v3: 22d99ff167dcbfadc220852dde48c13dca87998c0756095f1e254ceb7604a03b; v4: a21e6c6f8f6b2732a5f849d2446f13d9d42a1104409b04c6c9ff20ea6415b4aa.
- No hay referencias literales a esos catálogos en tests o loader; el loader acepta rutas configuradas dinámicamente, por lo que el archivo no impide cargarlos. v5 también permanece en draft. npm run check: 439 pruebas, 416 aprobadas, 23 omitidas, 0 fallos; tsc sin errores. Nivel N2; no demuestra calidad de esos catálogos históricos.

## M4 · cliente OpenRouter para producto

- agent:gpt-6 implementó un cliente para juez y evaluador de producto: endpoint HTTPS fijo, límites, uso solicitado, USD informados opcionales, costo de tokens parciales, cancelación y errores 402/429 separados. La revisión agent:gpt-6-luna detectó y llevó a corregir errores de cancelación, contadores parciales, Retry-After, tamaño de entrada y filtrado de excepciones de objetos hostiles.
- Pruebas con fetch simulado 21/21. Node 24: npm run check 460 pruebas, 437 aprobadas, 23 omitidas y 0 fallos; tsc sin errores. Nivel N1: sin API ni modelo real. Todavía no conectado a eval run, no acumula costos de juez ni aplica por sí mismo el tope del dueño.
- Se consultó documentación oficial de OpenRouter sobre usage.include, usage.cost y límites de clave. Se necesita una clave limitada en el proveedor para asegurar el máximo autorizado de USD 1 por corrida; el dueño indicó continuar por ahora sin clave.
