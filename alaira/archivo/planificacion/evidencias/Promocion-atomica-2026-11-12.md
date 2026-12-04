# Aceptación y marca en una transacción — 2026-11-12

Estado: avance local del goal; G1–G4 abiertas. Rama `alaira/main`, sin commit ni push. Solo modelos fixture, SQLite/Git y procesos locales de prueba; sin GPU ni llamadas API.

## Fallo demostrado

La promoción escribía aceptación y marca por separado. Con retención máxima de un registro, la marca fallaba pero quedaba una aceptación publicada. La regresión reprodujo exactamente ese estado: esperaba cero registros y encontró uno.

## Implementación

- `issueAcceptedCandidateMark` valida la credencial host antes de escribir. `ExperimentLedger.appendAcceptanceWithMark` guarda aceptación y marca bajo un único `BEGIN IMMEDIATE`/commit. Ambas inserciones pertenecen al mismo hash chain; un error de capacidad, formato o versión revierte el par completo.
- El commit compara dentro de la transacción el tip observado al preparar la promoción. Si cambió, no agrega registros. Se comprueba que la marca y la aceptación usan la misma versión de gate.
- `PreparedPromotion` contiene la aceptación aprobada, los campos de verificación y el tip esperado, sin credenciales ni cuerpos de tareas. El host persiste esa preparación completa en su intención antes de iniciar el commit.
- La recuperación valida la preparación y sus identidades. Si el ledger sigue en el tip esperado, confirma el par sin repetir evaluación. Si el par ya estaba confirmado, solo reconcilia el puntero y termina el journal. Un cambio no relacionado o una intención incompleta se rechaza; no se inventa una marca ni se cambia el tip guardado para forzar el commit.
- Las formas JSON/SQLite de los registros y la semántica de perfil `gamma-3` permanecen iguales. No se reescriben historias ni se convierten antiguas aceptaciones parciales en promociones válidas.

## Evidencia nativa

La prueba del Loader intercepta únicamente el límite de SQLite para terminar el proceso después del `INSERT` real de la candidata, mientras la transacción sigue abierta. El proceso sale con código 86, sin ejecutar `finally`.

El padre abre el ledger tras la caída y encuentra **cero registros**, en vez de una aceptación suelta. El siguiente proceso arranca el mismo servicio con el mismo journal y confirma la preparación. Termina con dos registros —aceptación y marca—, el perfil correcto activo y el digest exacto de la baseline como destino de rollback. El archivo de solicitudes de modelo permanece byte a byte igual. Un reinicio con otra política se rechaza sin llamadas ni cambios en el ledger; con la política original sí se recupera.

También siguen pasando las caídas antes y después del puntero. Si el par ya existe, el reinicio no duplica sus registros ni reinicia el destino de rollback. Las campañas fixture usan C4 para aceptar una candidata más costosa; eso no constituye aceptación bajo la gate completa ni mejora científica.

## Comprobaciones

- **36 pruebas aprobadas en cuatro archivos fuente**: ledger, gate, loop y Loader.
- **9/9 casos del Loader compilado bajo Node normal**, incluyendo las tres ventanas de caída.
- Casos adicionales verifican credencial falsificada, tip cambiado y versión de mark distinta: todos preservan el ledger previo. La retención insuficiente ya no publica la aceptación.
- `tsc -b packages/alaira/self-improving`: código 0. Bundles de experiment-ledger, gate y self-improving generados. Lint principal y correcciones focalizadas aprobados.
- Seis pares bilingües consistentes, guías de migración conformes y doce documentos sin enlaces inválidos. Se añadió la referencia del ledger y se actualizaron los documentos que todavía describían aceptación–marca como pendiente. `git diff --check`: código 0.
- La revisión de prosa se limitó a estas referencias, guías y sus JSDoc; no incluyó ni modificó `vendor/`.

Logs de la raíz del workspace: `.runtime/goal-atomic-promotion-source-2026-11-12.log`, `.runtime/goal-atomic-promotion-built-2026-11-12.log`, `.runtime/goal-atomic-promotion-lint-2026-11-12.log` y `.runtime/goal-atomic-promotion-final-lint-2026-11-12.log`.

## Pendiente

La transacción del ledger no hace globalmente atómico el cambio de puntero. La recuperación de promoción cubre las ventanas probadas, pero el rollback todavía necesita intención y recuperación durables ante caída entre sus propios efectos. Tampoco se certifica aquí concurrencia completa entre campañas o pérdida eléctrica.

Siguen abiertos sealed independiente y su presupuesto, declaraciones/evidencia reconstruibles del proposer y modelo, superficies distintas de prompts, seguridad nativa, build agregado, UI/exportación y el estudio completo C0–C7 con tareas, potencia, modelos y semillas. Las comprobaciones locales no cierran G1–G4 ni sustituyen los resultados científicos.
