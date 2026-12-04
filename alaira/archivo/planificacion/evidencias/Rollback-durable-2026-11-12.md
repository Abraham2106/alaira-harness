# Rollback durable — 2026-11-12

Estado: avance local del goal activo, sin commit ni push. G1–G4 continúan abiertas.

## Fallo reproducido y comportamiento

La regresión reprodujo un cambio de puntero anterior al append: con el ledger lleno, el rollback fallaba pero dejaba otro perfil activo. Ahora el gate verifica el archivo de destino y su marca previa, registra la transición exacta contra el tip esperado y después restaura el puntero. Si el append falla, el puntero permanece igual. El fallo posterior a ese registro deja una decisión recuperable.

El puntero conserva `revertMarkDigest` junto al perfil anterior. Restaurar escribe el perfil y su marca existentes, sin inventar otra aceptación ni dejar un destino de undo inverso. Activar de nuevo el mismo perfil conserva el destino anterior. La recuperación separa identidades de modelo, respeta una promoción posterior y rechaza perfiles activos incompatibles o registros antiguos sin destino.

El servicio reconcilia el rollback antes de recuperar promociones o hacer inferencia. Una transición perteneciente a la campaña actual la termina con `rolled_back`. Repetir el arranque no añade llamadas ni duplicados al journal o ledger.

## Evidencia ejecutada

- Suite fuente: **52 pruebas aprobadas, 8 archivos**, incluyendo ledger, gate, perfiles, loop, journal/host y los 11 casos del Loader.
- Loader con paquetes compilados y Node normal: **11/11 aprobados**. Los dos casos nuevos terminan el proceso con código 86 antes/después de la escritura real del puntero de rollback. El padre comprueba tres registros del ledger, destino exacto y ausencia de etiquetas sealed ficticias. El reinicio restaura el destino; un tercer arranque conserva bytes de solicitudes, ledger y journal.
- Gate: **8/8 aprobados** tras añadir la comprobación explícita de lectura de rollback histórico sin transición y rechazo de su recuperación automática, sin cambios de estado. También conserva la marca anterior, aísla otro modelo y respeta una promoción posterior.
- `tsc -b packages/alaira/self-improving`: código 0. Bundles de userland, experiment-ledger, gate y self-improving generados correctamente.
- Lint focalizado del código de rollback aprobado. Siete pares bilingües consistentes, catorce documentos con enlaces válidos y tres guías de migración conformes. `git diff --check` sin errores; avisos CRLF de archivos preexistentes.

Logs del workspace: `.runtime/goal-rollback-source-2026-11-12.log`, `.runtime/goal-rollback-lib-2026-11-12.log`, `.runtime/goal-rollback-lint-2026-11-12.log`. El último caso histórico se verificó con una repetición focalizada de gate.

## Compatibilidad y límites

Los nuevos campos son opcionales en los lectores actuales. No cambian la tabla SQL ni reescriben hashes históricos. Los lectores antiguos estrictos rechazan los campos nuevos; se documenta la actualización conjunta de lectores, sin eliminar campos o fabricar datos históricos para forzar compatibilidad. No se modificó el formato Session.

El rollback probado es solicitado explícitamente por el host fixture, con `sealedPartitionConsumed: false`. No constituye un checkpoint sealed ni demuestra regresión científica. Las etiquetas de regresión sealed solo se añaden cuando el llamador declara consumo. Ledger y puntero son efectos distintos con recuperación; no se afirma una transacción global, concurrencia completa, resistencia a pérdida eléctrica ni reparación automática de un archivo activo corrupto durante bootstrap.

Siguen pendientes sealed independiente con presupuesto durable, evidencia reconstruible del modelo/proposer, integración de superficies distintas de prompts, seguridad nativa, build agregado, UI/exportación y el estudio C0–C7 con tareas representativas, potencia, familias local/API y semillas independientes. No hubo nuevas llamadas pagas ni cambios a modelos, sesiones o homes del usuario.
