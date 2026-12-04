# Checkpoint — almacenamiento de auditoría

WP1.4 parcial, almacenamiento integrado en84b5ff59ef con hooks normales aprobados y árbol limpio. El agente principal implementa directamente; lanesL4/L5 se revisaron de solo lectura y se preservan. No hay nuevo evento de Session, tool, RPC ni exporter de red.

`packages/alaira/audit` implementa un servicio host-only sobre SQLite nativo de Node. `append` espera apertura y commit; errores se propagan al consumidor para impedir autorizaciones sin registro. Cada hecho contiene IDs opacos de operación/actor, Session opcional, origen, acción nominal, política, fase y resultado. Parser estricto rechaza campos adicionales y restringe caracteres/longitud; la autenticación del actor corresponde a la admisión, no al parser.

La base usa WAL/FULL y transacción immediate. Valida la cadena retenida antes de escribir; secuencias contiguas y SHA256 detectan alteraciones internas. Triggers rechazan update/delete ordinarios. Versiones desconocidas o corrupción fallan sin borrar evidencia. Retención explícita: alcanzar maxRecords rechaza el append y exige mantenimiento del host; no elimina registros ni inventa outcomes para decisiones incompletas.

## Evidencia ejecutada

- Siete pruebas pasadas en dos archivos: SQLite real/reopen/dos conexiones, rechazo update-delete, campos sensibles extra/identificadores inválidos, frontera de retención, corrupción/versiones, alteración de un hecho después de retirar el trigger y composición YAML/Loader con teardown/reapertura.
- Tipos del paquete, lint acotado y bundle pasados. Entrada pública construida: append/read/teardown con SQLite temporal real pasó en Node.
- Catálogo Cordis127artefactos/3escritos; tres pares bilingües consistentes y53grupos de subsistemas conformes.
- Dependencias offline, solo paquetes existentes/enlaces workspace, cero descargas. Logs privados `.runtime/wbs-w1-audit-*.log` fuera del repositorio publicable.

## Límites reales

No existe ancla externa para detectar sustitución/truncado completo de la DB por un actor privilegiado. Los triggers no protegen contra un administrador que los borre. No se afirma protección contra administrador local ni ACL Windows creadas por modePOSIX: el directorio hereda las ACL del host y su control debe verificarse al desplegar. La verificación por lectura/append es lineal y está acotada por maxRecords. Ningún HTTP export ni rotación automática implementados.

**Falta la integración** de decisiones, aprobaciones y resultados con policy/admisión/Remote Control; el writer aislado no cierra WP1.4 ni G1. Próximo paso: origen establecido por autoridad del host, default desconocido restrictivo, guard monotónico del core y auditoría antes de efectos. No copiar el fallback inseguro de laneL4 ni añadir un eventoSession obligatorio desconocido.

Rollback limitado al commit de este servicio/mapas/documentación. No borrar bases retenidas, sesiones, homes, modelos ni lanes ajenos. Telemetría y envío de sesiones permanecen apagados.
