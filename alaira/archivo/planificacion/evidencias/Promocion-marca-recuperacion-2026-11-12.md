# Marca vinculada al perfil y recuperación de promoción — 2026-11-12

Estado: avance local del goal; G1–G4 abiertas. Sin commit, push, GPU ni llamadas API. Los procesos de prueba usan homes y repositorios temporales propios; el modelo es fixture.

## Regresiones reproducidas

La marca anterior sellaba el digest del diff, no el perfil completo. La reconciliación aceptaba un hint de perfil sin vincularlo a esa marca. Una prueba falló al comprobar el digest completo esperado. Otra regresión reprodujo que reconciliar después de un rollback reactivaba el perfil descartado: la promesa se resolvía y modificaba el puntero cuando debía rechazar.

## Cambios

- `gamma-3` sella en `artifactDigest` el digest del perfil archivado completo. El ledger conserva el `diffDigest` de la candidata por separado. No cambia el layout JSON/SQLite ni se reescriben registros históricos; la versión de gate distingue la semántica. Marcas `gamma-1`/`gamma-2` siguen siendo legibles, pero no autorizan recuperación automática de perfiles.
- La promoción requiere el almacén y verifica la revisión archivada antes de registrar aceptación. La recuperación verifica la marca, su aceptación inmediatamente anterior y el digest de métricas. Un hint diferente, una revisión corrupta o un rollback posterior impiden reactivar el perfil.
- El host escribe una `promotion_intent` antes de los efectos de ledger/puntero. Al reiniciar, termina una promoción con marca ya comprometida antes de abrir otra evaluación. Verifica campaña, candidata, diff, perfil, política de gate, suite y driver. Completa journal/idempotencia y la ronda sin repetir inferencia ni emitir otra marca.
- Si el puntero ya estaba activado, no vuelve a activarlo: conserva el digest exacto de la baseline como destino de rollback. Una intención sin marca comprometida no basta para promover y falla antes de evaluar.
- El journal verifica ahora los digests almacenados y la continuidad de secuencias antes de confiar en intenciones o costos. Su campo de payload `digest` queda reservado al escritor. Pruebas con modificación directa de SQLite confirman rechazo de payload alterado y secuencia cambiada.
- El encabezado de auditoría del host identifica inicialización con `phase: started`. Se eliminaron los ceros de usage no medidos y la declaración prematura de finalización; costos y resultados reales permanecen en sus observaciones de evaluación.

## Prueba nativa mediante Loader

La entrada de prueba arranca app-boot/Loader y termina abruptamente el proceso con código 86, saltándose `finally`, justo antes o justo después de la escritura real del puntero. El padre conserva el mismo cwd y ejecuta de nuevo el servicio por `start()`.

En ambos casos, fuente y compilado:

- El reinicio devuelve una ronda promovida sin añadir llamadas al archivo de solicitudes del modelo.
- El ledger conserva exactamente sus dos registros originales; no duplica aceptación ni marca.
- El puntero activo coincide con el perfil sellado y mantiene como `revertDigest` el digest de la revisión baseline 1.
- Solo existe una entrada `promote` en el journal y los bytes de autoría siguen intactos.
- Un intento de reinicio con gate normal en vez de la C4 original se rechaza sin inferencia. Reponer la política original permite terminar la recuperación.

Se usa C4 para el fixture más costoso; esa marca no representa aceptación bajo la gate completa ni mejora científica. La interrupción real del proceso prueba esta ventana de recuperación, no una pérdida eléctrica ni aislamiento del sistema operativo.

## Verificación

- **36 pruebas aprobadas en cinco archivos fuente**, incluyendo gate, ledger histórico, integridad del journal, loop y Loader.
- **8/8 casos del Loader con Node normal**, incluidas las dos caídas nativas y su reinicio.
- Las dos pruebas del journal pasaron nuevamente tras ajustar su teardown. La prueba focalizada del host confirmó el encabezado `started` y usage ausente.
- `tsc -b packages/alaira/self-improving`: código 0. Bundles gate/self-improving generados; el último probe compilado confirmó marca `gamma-3`, auditoría sin usage ficticio y 11 llamadas / 88 tokens.
- Lint de los archivos afectados aprobado mediante el conjunto principal y las correcciones focalizadas. Tres pares bilingües consistentes, guía de migración conforme y seis documentos sin enlaces inválidos. `git diff --check` terminó con código 0.

Logs de la raíz del workspace: `.runtime/goal-recovery-source-2026-11-12.log`, `.runtime/goal-recovery-built-2026-11-12.log`, `.runtime/goal-recovery-lint-2026-11-12.log`, `.runtime/goal-recovery-final-lint-2026-11-12.log`, `.runtime/goal-recovery-host-lint-2026-11-12.log` y `.runtime/goal-recovery-compiled-audit-2026-11-12.log`.

## Pendiente para cerrar el objetivo

Falta resolver la ventana aceptación–marca: todavía son dos escrituras, y una intención sin marca comprometida se rehúsa en vez de inventar una aceptación. El rollback completo también necesita consistencia durable ante caída entre sus efectos; bloquear una resurrección después de un rollback terminado no prueba esa atomicidad.

Siguen pendientes sealed independiente con su presupuesto e integración, superficies distintas de prompts, registro reconstruible de entradas de modelo, seguridad nativa, build agregado, UI/exportación y el protocolo científico completo C0–C7. El build agregado previo conserva sus fallos documentados; estas comprobaciones focalizadas no lo convierten en verde ni cierran G1–G4.
