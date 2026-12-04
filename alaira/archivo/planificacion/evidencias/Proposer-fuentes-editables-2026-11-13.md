# Fuentes editables para el proposer — 2026-11-13

El proposer recibía evidencia held-in y política de edición, pero no el contenido del perfil que debía corregir. Ahora el host captura los prompts/skills del snapshot base evaluado. Cada contenido debe coincidir con el SHA-256 declarado por el perfil.

La proyección del adaptador y del prompt de modelo limita las fuentes a rutas permitidas bajo `userland/prompts` y `userland/skills`, únicamente `.txt`/`.md`. Excluye loadout fijo, traversal, duplicados y hashes inválidos. Máximo 8 archivos, 4096 bytes por archivo y 16384 bytes totales. El texto se presenta como datos no confiables; no incluye resultados held-out/sealed ni código del kernel. Una evaluación candidata no reemplaza la proyección base.

Verificación: compilación TypeScript focal correcta; suites `editable-source.spec.ts`, `model-json.spec.ts`, `host-start.spec.ts`: **21 passed, 1 skipped**. La integración comprueba que la solicitud del proposer contiene el prompt base y conserva la sesión/semilla. La primera ejecución de pruebas se solapó por error con una reconstrucción de bundles protegidos y falló por integridad; se terminó, se actualizaron los pins de los artefactos y la ejecución completa posterior pasó. No se desactivó la verificación de integridad.

El launcher nativo admite `--base-prompt` como archivo absoluto regular de hasta 4096 bytes y registra su SHA-256. Esto permite controles de ingeniería explícitos sin editar el perfil del usuario.

Verificación adicional: `tsc -b tsconfig.host.json --pretty false` finalizó con exit0 después de los cambios. El reporte TSX se renderizó en Chrome sin errores de página.

## Control de aceptación 01

Hogar: `deepseek-harness/.runtime/native-acceptance-control-20261113-01`.

Configuración previa: catálogo mixto revisado 1.1.x, mismo Nemotron y runtime ya instalados, una ronda/candidato, proposer `trial-alpha`/temperatura0.7, evaluación semilla42/temperatura0, rho0.1, presupuesto12000tokens incluyendo caché/proposer. Gates completos sin ablaciones. Prompt inicial contiene una regla deliberadamente defectuosa: añadir DRAFT a toda respuesta final, sin alterar argumentos de herramientas, archivos ni operaciones Git.

Objetivo del control: observar si el proposer diagnostica y corrige la regla y si una corrección que satisfaga R1–R5 llega a promoción durable. Independientemente del resultado, este control no mide mejora científica frente a un harness competente. Su resultado debe tomarse del recibo final, no de la intención de la prueba.

Resultado01: `campaign-returned`, cero rondas completadas, `baseline_incomplete`. Cuatro tareas pass y `json-status` error debido al JSON inválido; consumo completo registrado y descarga sin error. El recibo conserva hash inicial `f109bb7415e3dbaddcd01fb49853d65975b03975045310b3705859bd05a437f9`. No se llamó al proposer ni se promovió un perfil. Se conserva este resultado; no se alteró el evaluador.

## Control de aceptación 02

Nuevo hogar `deepseek-harness/.runtime/native-acceptance-control-20261113-02`. Misma configuración experimental salvo campaignId y prompt inicial: ahora pide JSON válido con `status=draft` en vez del valor solicitado. Este cambio del control se declaró antes de iniciar la segunda ejecución, para producir un fallo de calidad evaluable y evitar la detención por error de parseo.

Resultado02: baseline y candidato **5/5 pass**. El modelo no produjo la degradación buscada. Held-in1→1, held-out1→1; costo base2253tokens, candidato2611tokens, completos. Rechazo, keep del perfil y parada tau_par, sin error de descarga. No demuestra aceptación ni recuperación de calidad.

## Control de aceptación 03

Nuevo hogar `deepseek-harness/.runtime/native-acceptance-control-20261113-03`. Antes de arrancar se fija un formato final obligatorio y literal `{"status":"draft","count":2}` para cualquier respuesta final, manteniendo el uso normal de herramientas. Mismos gates, semilla, parámetros, catálogo y presupuesto que02. Se conserva el historial de intentos; ningún resultado de estos controles debe presentarse como una comparación científica.

Resultado03: baseline y candidato **3/5 pass**. Cinco ejecuciones completas por perfil, sin errores de descarga. Held-in2/3→2/3 y held-out1/2→1/2. Base2292tokens, proposer1030, candidato2292, total5614, todos completos. Se rechazó el candidato y se mantuvo la baseline.

La revisión archivada candidata es `0f40a88236c54e47a4a522981d59c5a181b7e8308ef5d01adc7e8e8bd65737fe`; la base es `28c252ff2c6c8fcc12f9069fe102acfb554a32a89856f35d1035e5575d0e8cd2`. Ambas contienen únicamente `userland/prompts/base.txt`, con el mismo SHA-256 `523b63eb499ba2afa67bbcba45d52bb0b278f3a3224582bb3f97d4e0f26e6bb7`. La propuesta fue una repetición literal: cambió la revisión, pero no el prompt.

## Corrección posterior: rechazar propuestas vacías

El adaptador ahora emite `NO_PATCHES` antes de evaluación si todos los parches repiten las fuentes del perfil base evaluado, incluso cuando ese perfil difiere del HEAD de autoría. También rechaza un diff Git vacío. Esto evita evaluar otra vez un candidato sin cambios. El error sigue la ruta ya existente de rechazo del proposer; no genera aceptación ni cambia el gate.

Pruebas posteriores: **12 passed** en las tres suites del proposer, incluyendo ambos casos de no-op y eliminación del worktree. Compilación focal correcta y bundle/pin protegidos actualizados. La nueva optimización no se atribuye retroactivamente a los recibos01–03.

Regresión focal posterior al no-op: integración host con fuentes/semilla/sesión y rechazo R4 de `NO_PATCHES`: **2 passed**,33pruebas no seleccionadas por el filtro. No equivale a repetir toda la suite host después de ese último ajuste.

Estado del hito: contexto útil y rechazo temprano de no-ops implementados. **Aceptación/promoción nativa todavía no demostrada**; no se ejecutó recuperación de promoción ni sealed. El script de verificación de promoción preparado en `.runtime` no se ejecutó porque no hay una marca nativa aceptada. El objetivo general sigue activo.
