# Checkpoint sealed independiente y presupuesto durable — 2026-11-12

Estado: avance local del goal activo; G1–G4 abiertas; sin commit ni push.

## Hallazgos y corrección

El runner sealed anterior conservaba el contador solamente en memoria y lo reiniciaba al reconstruirse. También sustituía uso faltante por latencia y promediaba solo resultados con métrica, sin distinguir ejecuciones incompletas. Estos comportamientos no permitían verificar el presupuesto o comparar costos coherentes.

Ahora `SealedCheckpointRunner` exige un `statePath` absoluto. Su SQLite privado vincula el catálogo, la partición sealed, las inscripciones, las repeticiones y `nSl`; cambiar esa política en el mismo archivo falla. Cada ID se reserva una sola vez mediante una transacción inmediata antes de llamar al evaluador. Competencia, reinicio, error o caída no liberan la reserva. `nSl` cuenta invocaciones de checkpoint; cada invocación ejecuta sus repeticiones declaradas y puede incluir varios pasos del modelo. No es un techo de tokens ni de tareas del estudio.

Los resultados contienen métricas, costo total en tokens con completitud explícita, conteos observados, identidades de plan/modelo/evaluador y, en la ruta del host, el digest del perfil materializado. Los fallos retienen el costo medido; las ejecuciones no soportadas o con error no desaparecen del denominador ni se declaran completas. Las reservas interrumpidas quedan consumidas sin resultado inventado. No se almacenan textos de tareas, prompts o trazas en el presupuesto, solo identidades y recibos numéricos; el hash de ejecución incluye los inputs reales y el perfil, sin conservar su contenido.

## Integración del host

`executionMode` conserva `campaign` por defecto. Un Loader independiente, configurado con `executionMode: sealed` y `sealedEvaluation`, llama a `runSealedCheckpoint(id)`. La inscripción fija el digest de la tarea sealed y el del perfil archivado. El host verifica la identidad del modelo, carga ese perfil desde una copia aislada y proporciona sus overlays reales. No modifica el puntero activo ni agrega resultados al ledger o journal ordinarios.

El modo sealed rechaza `start()` y produce dependencias con el optimizador deshabilitado; llamar directamente al loop tampoco elude esa restricción. El modo campaign rechaza la operación sealed. La ruta ordinaria nunca recibe los resultados del checkpoint. El builder cierra los recursos adquiridos si falla la construcción y conserva las causas de fallo de limpieza.

La separación de modos es una comprobación de la aplicación; el despliegue sigue siendo responsable de lanzar procesos separados y proteger sus archivos. La prueba nativa sí ejecuta procesos diferentes. Este mecanismo no convierte por sí solo una configuración local, posterior a una campaña, en un protocolo científicamente prerregistrado.

## Evidencia ejecutada

- **56 pruebas fuente aprobadas en siete archivos**: particiones/campañas, host, loop, journal, linaje, gate y Loader. El archivo de particiones incluye competencia entre dos instancias, costo total, uso faltante, costo retenido de una llamada fallida, datos no soportados y rechazo de política modificada tras reabrir.
- **13/13 casos del Loader compilado aprobados** bajo Node normal, incluidos los dos nuevos casos sealed. Las comprobaciones posteriores del digest persistido se verificaron además en los dos casos focalizados, desde fuente y desde paquetes compilados.
- El ciclo fixture realiza 11 llamadas sin enviar la instrucción sealed. Otro proceso evalúa el checkpoint con el perfil promovido y una llamada adicional: 80 tokens fixture, una ejecución completa y puntuación 1. El padre verifica que ledger, journal y puntero permanecen iguales. Modos incompatibles se rechazan antes de inferencia.
- La inyección nativa termina el proceso con código 86 tras el `COMMIT` real de la reserva y antes de la llamada al modelo. El padre observa una reserva, cero resultados y ninguna nueva solicitud. El reinicio rechaza el ID consumido y conserva todos los registros ordinarios.
- El recibo durable contiene el digest exacto del perfil y no contiene la instrucción de la tarea ni el texto del overlay. Las pruebas de modo revisan también la desactivación en el ejecutor ordinario y la configuración disabled.
- `tsc -b packages/alaira/self-improving`: código 0. Bundles de task-suite y self-improving generados; se conserva el worker verificador como sidecar. Lint focalizado aprobado. Tres pares bilingües consistentes; seis documentos con enlaces válidos; guía de migración conforme. `git diff --check` sin errores, con avisos CRLF en archivos preexistentes.

Logs del workspace: `.runtime/goal-sealed-final-source-2026-11-12.log`, `.runtime/goal-sealed-final-lib-2026-11-12.log`, `.runtime/goal-sealed-receipt-source-2026-11-12.log`, `.runtime/goal-sealed-receipt-lib-2026-11-12.log`, `.runtime/goal-sealed-lint-2026-11-12.log`, `.runtime/goal-sealed-final-lint-2026-11-12.log`, `.runtime/goal-sealed-host-guard-lint-2026-11-12.log` y `.runtime/goal-sealed-host-final-lint-2026-11-12.log`.

## Compatibilidad y pendientes

El nuevo archivo SQLite tiene propietario, application ID y versión propios; rechaza archivos de otro propietario. No modifica las tablas de sesiones, ledger o journal existentes. El antiguo contador en memoria no ofrece un historial fiable para migrar: no se deben declarar gratuitas consultas anteriores. Se añadió la dependencia de pruebas del CLI al paquete task-suite y su entrada workspace en el lockfile; no se instalaron paquetes ni se borraron cambios previos.

Queda conectar una regresión sealed observada con la decisión durable de rollback y registrar su consumo para esa decisión. El API de rollback que recibe un booleano no basta para certificar esa integración. También faltan vectores científicos pareados, protocolo y análisis de potencia, C0–C7, familias local/API, semillas del proposer, seguridad nativa, superficies distintas de prompts, evidencia reconstruible de sesiones/modelo/proposer, build agregado y UI/exportación. Los modelos de estas pruebas son fixtures; no prueban generalización, mejora de un modelo real ni una campaña científica. No hubo llamadas pagas, compras o publicación.
