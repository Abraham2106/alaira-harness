# WP2.5 — Consumo del framing en Codex

Fecha: 6 de noviembre de 2026, Costa Rica. Base ac48a92292. Ejecución directa; commit c705f76cc3 con hooks normales aprobados, sin push; entrega parcial, no cierre G2 ni certificación de CLI.

## Implementación

`subagent-codex` recibe el campo opcional `maxProtocolFrameBytes`, sin un techo arbitrario por defecto. Lo valida antes de spawn incluso en el entrypoint startCodexRun directo. El propietario de run lo pasa a CodexAppServerWire, que selecciona el dialecto Codex del transporte compartido y conecta fallos de framing al canal fatal existente.

Un framing inválido durante startup recorre el rollback existente antes de rechazar. Después de publicación, el resultado se vuelve error con diagnóstico seguro; el dueño de la activación sigue obligado a esperar dispose para liberar el proceso. No se convirtió result en prueba de liberación, ni EOF en éxito. No se cambió el modo de permisos nativo, el ejecutable fijado ni el manejo de credenciales. La opción es aditiva, no habilitada en perfiles privados y no acredita confinamiento OS.

## Verificación y documentación

- Cuatro casos focalizados pasaron, 55 fuera de selección: handshake previo, lifecycle previo y dos casos nuevos sobre procesos simulados que cubren límite inválido antes de spawn, fallo de arranque con terminación, turno válido estricto y fallo publicado con dispose/ausencia simulada. No se ejecutó una CLI nativa ni se usaron cuentas.
- Tipos finales del paquete y host, lint de archivos tocados, pares y hooks normales aprobados. Bundle Remote Control actualizado: 16,59 kB. Bundle Codex final aprobado: 32,21 kB; EXIT=0. Worktree limpio. El filtro combinado de build no encontró configuración; se usó el filtro exacto de Codex y el config local de Remote Control, sin repetir pruebas nativas.
- El catálogo de configuración reveló 57 campos Alaira previamente sin JSDoc. Se documentaron en seis archivos y el generador normal pasó: tres artefactos calculados, dos actualizados; los catálogos EN/ZH ahora incluyen el nuevo campo Codex y las configuraciones Alaira recientes.
- Antes de los ajustes mecánicos de lint se comparó el JavaScript transpilado sin comentarios de esos seis archivos con HEAD: idéntico. El lint detectó cinco callbacks preexistentes en remote-control; se normalizaron llaves y Promise.resolve(false), manteniendo la denegación remota. RC sigue aplazado/apagado; esto no cuenta como validación de seguridad remota.
- Catálogo Cordis: 127 artefactos calculados, ninguno modificado; pares EN/ZH comprobados. No se añadieron dependencias, protocolos de agente paralelos, pesos, procesos GPU ni envíos externos.

## Pendiente y rollback

Quedan wrapper AgentDriver, versión/capacidades/probe, presupuesto acumulado y evidencia OS por producto/operación. Claude, Cursor y OpenCode no quedan certificados por esta entrega. WP2.5 y WP2.6 siguen abiertos. Telemetría apagada y RTX2050 preservadas; DeepSeek no se probó.

Omitir maxProtocolFrameBytes restaura el modo permisivo anterior. Revertir solo el commit de esta entrega y reconstruir Codex/Remote Control afectados; conservar el transporte compartido del commit anterior y los datos del usuario. Los catálogos se regeneran desde las declaraciones originales, sin editar manualmente regiones generadas.
