# WP2.5 — Framing compartido y acotado

Fecha: 6 de noviembre de 2026, Costa Rica. Base: a4a58d7580. Estado: entrega parcial guardada en ac48a92292; hooks normales aprobados, sin push; no cierre WP2.5/WP2.6/G2.

## Cambio

Se reutiliza `packages/sdk/protocol`, transporte que ya consume el SDK y Codex, sin crear un segundo protocolo de agente. Tercer argumento opcional `JsonRpcLineLimits`: máximo explícito de bytes por frame entrante, dialecto jsonrpc2/codex-jsonl y observador de fallo. No hay default numérico inventado. Consumidores actuales mantienen su comportamiento permisivo hasta optar explícitamente por el modo estricto.

El decoder trabaja sobre bytes, admite fragmentación dentro de caracteres UTF-8, copia solo fragmentos acotados y libera sus buffers al cerrar. Valida UTF-8 fatal, JSON/estructura/dialecto, tamaño incluyendo CR y excluyendo LF, EOF incompleto. Los fallos son terminales: código/posición sin payload, rechazo de pendientes y retirada de dispatch; observador que arroja queda contenido. Fallo de handler se clasifica sin exponer su excepción privada. La clase no mata procesos ni certifica éxito de tareas; los handlers previamente despachados mantienen su dueño.

El modo Codex omite jsonrpc al emitir y lo rechaza al recibir; el modo estándar exige 2.0. No equivale a negociar versión de producto, parsear resultados de tarea ni acreditar aislamiento. Respuestas sin correlación conservan la regla existente de ignorarlas. No limita salida acumulada, solo frame entrante; no activar una CLI basándose en esto.

## Evidencia

- 34 casos seleccionados aprobados: transporte previo, negativas estrictas, UTF-8 fragmentado/límite exacto/CRLF, invalidación permanente, EOF parcial, handler que arroja y handshake de Codex sobre streams simulados. 56 casos fuera de la selección, no declarados aprobados.
- Primera ronda anterior: 32/32 transporte/parser pasaron. La selección final añadió handler y handshake; no hubo lanzamiento de CLI ni cuenta, lectura de perfiles personales ni llamadas externas.
- Tipos agregados host aprobados; ajuste final del constructor comprobado además por tipos del paquete y lint. Par EN/ZH comprobado. Bundle final 12,78 kB y hooks normales aprobados. Smoke directo sobre el paquete compilado comprobó dialecto capturado pese a mutación del objeto original, rechazo de promesa pendiente y error sin payload privado; EXIT=0. Worktree limpio al cierre.
- El lint encontró comparación de unión literal y un mock sin tipado; correcciones puntuales preservan validación runtime para consumidores JavaScript. No se sustituyó ni relajó la semántica de negativas.
- Documentación EN/ZH de uso, fallos, límites y compatibilidad. Guía de actualización no requerida: opción aditiva, comportamiento por defecto sin cambios, sin formatos persistidos nuevos.

Fuentes oficiales consultadas: [Codex App Server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md), [ACP overview](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/draft/overview.mdx). La fuente actual confirma dialectos, no una versión instalada o una grabación nativa. Las muestras de las pruebas son sintéticas declaradas.

## Pendiente y rollback

Faltan wrapper AgentDriver, versiones/capacidades/probe, eventos/terminales por producto, controles acumulados y conexión del fallo al lifecycle del proceso confinado. Codex/Claude no se vuelven seguros por estar instalados; Cursor/OpenCode no se habilitan sin la evidencia exigida por spec 16. RC aplazado, DeepSeek excluido, telemetría apagada y RTX2050 preservados. No se descargaron pesos.

Rollback: omitir la opción nueva conserva el modo previo; revertir únicamente este commit restaura la implementación anterior. Reconstruir sdk-protocol y sus consumidores pertinentes; no borrar homes, sesiones, pesos o configuración personal.
