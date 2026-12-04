# 08 — Ledger de sesiones y auditoría

## Alcance vigente — 4 de noviembre de 2026

El usuario aceptó manualmente el funcionamiento del modelo local tras conversar y descargar/cargar el modelo. Esta aceptación no añade mediciones nuevas de VRAM ni benchmarks. La validación del proveedor DeepSeek oficial queda excluida por instrucción expresa; se conserva su código y la atribución MIT. RC permanece aplazado y desactivado. Para la entrega de ola 1 sin RC, los únicos pendientes son seguridad de evaluaciones y operación de auditoría; no reabrir los recorridos locales ya aceptados. Esto no cierra las olas 2–4 ni la G1 original.


Estado revisado 2026-11-07: auditoría operativa local entregada en 775ea3ee73: consulta de capacidad/cabecera y reconciliación, exportación exclusiva con flush/checksum, correlación de decisiones/resultados de herramientas y solicitudes de modelo. Integración web local y ACL documentadas en [la evidencia de entrega](../../planificacion/evidencias/Cierre-local-seguridad-auditoria-2026-11-04.md). No se repiten esas pruebas para esta revisión documental. La cobertura remota de WP1.4 y G1 original siguen pendientes porque RC está aplazado; no confundirlas con falta de auditoría local.

## 1. Objetivo

Reutilizar el log de sesiones durable y añadir auditoría append-only de acciones remotas/administrativas.
Permitir reconstruir quién inició una acción, bajo qué policy y cuál fue su resultado, con datos mínimos.
Mantener observabilidad sin introducir envío de telemetría o contenido privado.

## 2. Estado actual con archivos/símbolos verificados

Actualización: servicio host-only Audit y AuditLedgerSQLite con facts estrictos/IDs opacos, transacciones immediate/WAL/FULL, secuencia y hash por registro, límite de retención y rechazo de update/delete. Siete casos reales SQLite/Loader pasaron, así como tipos/lint/bundle y composición del artefacto construido. No modifica formatosSession ni activa redes. No tiene ancla externa contra truncado total/sustitución por administrador y no crea ACLWindows independientes. Ver Checkpoint-W1-audit-storage-2026-11-03.md. Las referencias siguientes conservan el diagnóstico inicial.

Inspección directa 2026-11-03: HEAD `2b6f6945ab`, WP-0.1 parcial con status tracked/untracked pendientes.
`deepseek-harness/packages/session/session-persistence-jsonl` contiene persistencia/migraciones; `packages/session-query/session-query-sqlite` es la ruta real del índice SQLite.
`deepseek-harness/packages/core/session/src/known-event-types.ts` contiene el conjunto generado de eventos conocidos y reglas de compatibilidad.
`00-estado-actual.md` también describe estos componentes; se contrastó la ruta del query package con su `package.json` actual.
El diagnóstico marca ledger de sesiones EXISTE y auditoría de acciones remotas/admin FALTA.
`session-telemetry` existe, pero el home desactiva plugin; no es canal de auditoría append-only.

## 3. Alcance y exclusiones

Incluye nuevo esquema append-only de auditoría para acciones privilegiadas y consulta/export controlados.
Excluye duplicar transcript, guardar prompts/tool args completos o habilitar telemetry/upload.
No cambiar archivos generados a mano ni asumir que `SessionEventMap` es extensible externamente.

## 4. Dependencias

Depende de contratos 03, policy 07 y modelo de amenazas 09.
10 requiere registrar autenticación, ACL, aprobación y acciones remotas de manera correlacionable.
Cambios a formato de sesión deben seguir AGENTS y guía de acknowledgements/migraciones del repo.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: event log JSONL de sesiones, ids de eventos y catálogo de tipos persistidos.
Propuesta: `AuditRecord` con id, instante, actor/origen, acción, recurso nominal, policy version, decisión y outcome.
Propuesta: cadena/hash de integridad o almacenamiento de solo append bajo permisos del host; sin prometer inmutabilidad absoluta.
Propuesta: auditoría independiente de telemetry y transcript; APIs restringidas a roles autorizados.
Los nombres/formato/eventos son propuestas hasta revisión con owners de session y L4/L5.

## 6. Flujo y estados

Antes de acción sensible, reservar correlación y registrar decisión allow/ask/deny.
Tras completar o cancelar, anexar outcome con referencia a la decisión y código tipado.
Escrituras concurrentes se serializan por ledger; lector valida esquema e integridad al abrir.
Exportación redacts campos sensibles según rol y conserva orden/event IDs originales.

## 7. Seguridad y recursos

No guardar texto de prompt, contenido de archivo, token, clave, cookie, payload de tool o header auth.
Restringir lectura y export de auditoría al host local/admin autorizado, con ACL revisable.
Append-only limita alteración accidental; controlar truncamiento, filesystem permissions y rotación.
No habilitar telemetría; las pruebas verifican ausencia de calls de envío.

## 8. Persistencia y compatibilidad

Versionar esquema monotónicamente y migrar con formato nuevo sin reescribir generaciones publicadas.
Desconocidos requeridos fallan seguro; eventos marcados ignorable se interpretan según contrato upstream.
Registros conservan timestamp/origen con zona/precisión explícita y retención configurable.
No crear ledger paralelo que duplique TASK-PLAN, WBS o status de ejecución.

## 9. Fallos, cancelación y recuperación

Si ledger no puede escribir una acción admin, bloquear acción salvo política explícita de emergencia auditada luego.
Fallo post-action deja decisión y outcome incompleto que lectura marca `pending/reconciliation`.
Corrupción de línea no elimina tail; preservar archivo, alertar y recuperar desde última frontera válida con backup seguro.
Cancelación registra reason code sin incluir contenido de señal o causa arbitraria.

## 10. Aceptación positiva y negativa

Positiva: cada allow/deny/approval y outcome remoto/admin queda relacionado, ordenado y recuperable.
Positiva: pruebas de concurrent writes, append-only, redacción, corruption y compatibilidad de versiones.
Positiva: no se emiten datos a telemetry ni se guardan cuerpos/secretos.
Negativa: rechazar overwrite silencioso, auditoría controlada solo por cliente o éxito sin registro requerido.
Negativa: session JSONL ordinario o mock no acredita append-only seguro de auditoría.

## 11. Verificación y rollback

Revisar generación/catálogos y ejecutar pruebas enfocadas del ledger antes de G1.
La afirmación inicial de que esta spec era solo propuesta quedó superada por las entregas del 3 y 4 de noviembre. La evidencia local no acredita transporte remoto, todos los caminos host que puedan evitar el observador ni auditoría de futuros ejecutores de candidatos. Esas integraciones deben aportar su propia correlación y sus negativos antes de habilitarse.
Rollback: mantener lectura de versiones persistidas y no borrar ledger; revertir solo writer nuevo si falla.
