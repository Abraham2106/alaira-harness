# Regresión sealed observada y rollback — 2026-11-12

Estado: avance local del goal activo. G1–G4 abiertas; sin commit ni push.

## Integración

La nueva operación independiente `applySealedRegression(id)` no acepta puntuaciones ni un booleano de consumo proporcionados por el llamador. Lee dos recibos completos del presupuesto durable mediante `readCheckpoint`. La configuración fija antes de consultar el par baseline/candidata y la regla `paired-mean-v1`; su digest forma parte de la identidad del presupuesto. Añadir o cambiar ese par después de las consultas rechaza la reapertura, sin restablecer su consumo.

El decodificador durable valida campos, identidades, costos y resultados numéricos por repetición. Recalcula medias, conteos y orden de observaciones; rechaza recibos fallidos, históricos sin observaciones, inconsistentes o con texto no permitido. El costo incompleto puede leerse como tal, pero no autoriza la decisión. `receiptDigest` es SHA-256 sobre los bytes UTF-8 exactos del recibo almacenado. Los cuerpos de tareas, prompts y trazas no forman parte de esos recibos.

La decisión requiere la misma tarea sealed, repeticiones, plan, modelo, evaluador y driver, costos completos, todas las ejecuciones acotadas y cero violaciones duras. Los perfiles deben corresponder al candidato activo y su destino de rollback, ambos con marcas válidas. Se cotejan las identidades de suite y driver con las evaluaciones aceptadas de ambos perfiles. Una baseline inicial sin marca no basta para esta ruta.

La regla revierte cuando la media de la candidata es estrictamente menor. También cuenta observaciones alineadas que pasan con la baseline y fallan con la candidata. Con media igual o superior conserva el estado. Es una regla operacional determinista, no una prueba estadística de generalización.

Antes de restaurar el puntero se agrega una entrada rollback con transición exacta, marca anterior, los dos digests de recibo, política, IDs de checkpoint y conteo de regresiones. Los motivos registran `dsl-checkpoint-regression` y `sealed-partition-consumed`. No se envían esos scores al gate ordinario ni al proposer. Repetir la misma operación completa una transición interrumpida, sin nueva inferencia o fila duplicada. Una promoción posterior o evidencia distinta rechaza la repetición.

`expectedTransition` impide aplicar la decisión a otra activación; el gate vuelve a comprobar el puntero después de preparar los archivos. Esto no certifica serialización global entre procesos independientes. La ruta genérica de rollback conserva compatibilidad para peticiones explícitas del host; declarar allí un booleano no acredita un checkpoint científico.

## Evidencia nativa y de bibliotecas

- **55 pruebas aprobadas en ocho archivos de bibliotecas/host**, incluyendo ocho casos del decodificador durable y el nuevo rechazo de metadatos sealed sin transición y consumo. Gate verificado de nuevo: **8/8**, incluida la negativa a aplicar una decisión sobre otra activación sin modificar ledger o puntero.
- Loader desde fuente: **tres casos de regresión/caída**, **tres de control** y **un caso adicional de vínculo al driver anterior** aprobados. Los controles conservan el estado cuando no hay regresión y rechazan uso incompleto o modelo distinto sin nuevas llamadas durante la decisión.
- Loader compilado bajo Node normal: **19/19 de la suite completa** aprobados. Después se añadieron y ejecutaron **dos casos focalizados**: rollback positivo y negativa por driver de la marca anterior. El archivo contiene ahora **20 casos distintos**, cubiertos entre la suite y la comprobación adicional; no se suman las repeticiones como casos nuevos.
- La fixture realiza dos promociones reales por el host y R1 sobre datos sintéticos, bajo la ablación explícita C4. El segundo perfil mejora held-in/held-out pero falla la tarea sealed que pasa con el anterior. Dos procesos independientes consultan ambos perfiles sobre la misma tarea; otro aplica la decisión sin llamadas al modelo.
- En las ventanas de caída antes/después del puntero, el proceso termina con código 86 tras registrar rollback. El reinicio restaura el digest y la marca exactos del primer perfil promovido. El ledger tiene cinco filas —dos pares aceptación/marca y un rollback—, sin duplicados. El archivo de solicitudes permanece igual; el journal ordinario no recibe métricas sealed. Reanudar la campaña revertida devuelve `rolled_back` sin inferencia.
- La prueba adicional cambia el driver entre las dos promociones y evalúa ambos checkpoints bajo el segundo driver. Aunque los recibos coinciden entre sí y con la candidata, el host rechaza la decisión porque la marca anterior corresponde al primero. Conserva puntero, journal y ledger.
- Tipos de self-improving y sus dependencias: código 0. Cuatro paquetes compilados: experiment-ledger, gate, task-suite y self-improving; los últimos dos cambios de vínculo a marcas se recompilaron y probaron por la ruta pública.
- Lint focalizado aprobado; seis pares bilingües consistentes, doce documentos con enlaces válidos y guías focalizadas conformes. `git diff --check` sin errores; avisos CRLF preexistentes. No se ejecutó ni se afirma el build agregado del repositorio.

Logs principales del workspace: `.runtime/goal-sealed-regression-final-source-2026-11-12.log`, `.runtime/goal-sealed-regression-loader-source-2026-11-12.log`, `.runtime/goal-sealed-regression-negative-source-2026-11-12.log`, `.runtime/goal-sealed-regression-loader-lib-2026-11-12.log`, `.runtime/goal-sealed-regression-mark-binding-source-2026-11-12.log`, `.runtime/goal-sealed-regression-mark-binding-lib-2026-11-12.log`, `.runtime/goal-sealed-regression-final-lint-2026-11-12.log`, `.runtime/goal-sealed-regression-last-lint-2026-11-12.log` y `.runtime/goal-sealed-regression-binding-lint-2026-11-12.log`.

## Compatibilidad y alcance pendiente

`sealedDecision` es opcional para los lectores actuales. Los registros antiguos conservan sus hashes y no se modifica la tabla SQL ni el formato Session. Lectores antiguos estrictos rechazan metadatos nuevos. Los recibos históricos sin observaciones se conservan, pero no se les inventan datos ni se reejecutan consultas consumidas para autorizar decisiones. Las guías indican actualizar lectores juntos y preservar archivos.

Los modelos de las pruebas son fixtures y los verificadores son sintéticos. C4 omite los criterios de seguridad/costo; esta aceptación controlada no demuestra mejora bajo C2 ni certifica seguridad nativa o generalización. Quedan el build agregado, integración y evaluación de superficies distintas de prompts, evidencia reconstruible de sesiones/modelo/proposer, linaje/UI/exportación completos y las campañas reales prerregistradas C0–C7 con potencia, tareas representativas, familias local/API, semillas independientes, transferencia, costos e incertidumbre. No hubo compras, consumo de APIs pagas, publicación ni cambios a homes/sesiones/modelos del usuario.
