# WP2.4 — Admisión de contexto y configuración durable

Fecha: 5 de noviembre de 2026, Costa Rica. Base: 91e6bec1b5. Ejecución directa. Estado: entrega parcial guardada en a4a58d7580, hooks normales aprobados, sin push; no cierre de WP2.4/G2.

## Implementado

Paquete opt-in `packages/alaira/context-policy`, sin cambios a core/agent-loop. Tabla de hasta 128 overlays exactos por proveedor/modelo, versión 1, id/revisión/origen, parser cerrado y SHA-256 reproducible. Límites de deployment inmutables separados de preferencias editables. Resolución contra metadatos reales del adaptador, con ventana `unknown` si no se informa. Fuentes de límites: profile/deployment/backend.

`agent/request` aplica el cap de salida antes del header durable. `llm/stream` rechaza antes de generar si falta cap, excede bytes UTF-8 del envelope completo, rebasa presupuesto estimado de entrada/salida o incluye media sin precio conocido. Usa el estimador existente de token-meter, explícitamente orientativo; no modifica mensajes congelados ni garantiza el ajuste del tokenizer nativo. Los controles desconocidos se rechazan completos; no se guardan opciones decorativas.

Loader/settings/config-editor gestionan la persistencia y edición atómica del campo volatile overlays; no hay otra base de datos ni modificación de eventos históricos. Configuración sin overlay conserva comportamiento previo. Las capacidades de compaction/spill no se exponen como implementadas. No se activa el plugin en el perfil privado del usuario ni se redimensiona la memoria nativa.

## Evidencia comprobada

- 11 casos focalizados pasaron tras corregir la tabla negativa para validar causas concretas: versión, números, campos prohibidos, duplicados, Unicode, estimación, precedencia, identidad congelada, cancelación y retirada por fiber. Adaptadores sintéticos, no benchmarks.
- Tipos agregados host finales aprobados con catálogo y esquema actualizados. Bundle final context-policy: 9,13 kB. Lint focalizado y hooks normales aprobados. Bundle del consumidor tool-cordis actualizado: 3,69 kB; la invocación inicial desde su directorio sin config local se corrigió al filtro exacto desde la raíz.
- Perfil web soportado, home temporal y motor sintético: guardado válido, rechazo atómico de campo compaction desconocido y mantenimiento de la revisión anterior. El adaptador recibió cap 32 en sus tres llamadas y request/header.data.header.config guardó 32. El servidor salió; un segundo proceso recuperó revisión 2 y volvió a aplicar cap 32 en sus tres llamadas. Duraciones del turno: 1431/1331 ms; NO son latencias de un modelo nativo.
- Ambos arranques conservaron autenticación 401, lectura local permitida y echo no clasificado denegado con auditoría; cuatro drivers locales fríos. Procesos finalizados y home exitoso eliminado. Reporte: [Ola2-contexto-web-2026-11-05.json](Ola2-contexto-web-2026-11-05.json).
- Prerrequisito corregido: el primer host no pudo importar Cordis porque solo se había actualizado el lockfile; se enlazaron dependencias locales offline y sin scripts/descargas. La primera lectura del header asumió una estructura equivocada y falló después del turno; se corrigió contra el escritor real y se repitió el recorrido. No se contó ninguno de esos intentos como aprobación.
- Catálogo Cordis regenerado: 127 artefactos calculados, solo 3 modificados para el nuevo servicio/tipos; tres pares EN/ZH registrados y comprobados. No hubo uso de credenciales, modelos cloud, descargas de pesos ni carga de GPU. RTX 2050, telemetría apagada y RC aplazado se conservan.

## Pendientes y rollback

WP2.4 no está completo: faltan compaction/spill editables bajo cuotas/redacción reales, política de inyección rastreable y conexión a perfiles userland protegidos. UI del contrato, ownership/cola GPU durable, CLI y baseline real siguen pendientes de Ola 2. No se declara G2 cerrada.

Desactivar/remover solo el plugin opt-in o restaurar un overlay previo por settings. Esto retira los límites adicionales sin borrar historial, pesos, perfiles de ejecución, sesiones ni spills. Un rollback del código revierte únicamente el commit de esta entrega y reconstruye context-policy y el catálogo consumidor tool-cordis juntos. No revertir el registro común de motores del commit anterior.
