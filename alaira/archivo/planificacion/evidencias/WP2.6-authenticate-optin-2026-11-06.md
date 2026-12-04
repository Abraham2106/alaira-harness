# WP2.6 — Intercambio authenticate ACP opt-in

Fecha: 6 de noviembre de 2026, Costa Rica. Base: 2dd5e12c33. Commit d80aa9cd14 con hooks normales aprobados y sin push. Entrega parcial, no cierre de WP2.6/G2 ni activación de una cuenta.

## Implementado

subagent-acp admite authMethod opcional. El parser de configuración y el entrypoint directo validan el identificador antes de asignar un proceso: no vacío, hasta 128 caracteres y sin controles. Tras initialize/validación de protocolo, se exige que el servidor anuncie exactamente el método elegido. Solo entonces se envía authenticate con methodId, una vez, antes de session/new. Sin configuración no se envía authenticate; no se elige automáticamente un método ni se envían argumentos de cuenta/token.

Método no anunciado falla con stage authenticate/category configuration. Rechazo del servidor falla con stage authenticate/category authentication y diagnóstico fijo sin copiar el mensaje remoto. La causa original queda interna siguiendo el contrato existente. Se reutiliza la carrera de cancelación/fallo de proceso y el rollback de startup; no se publica un handle de sesión tras fallo.

Este intercambio no implementa login interactivo, descubrimiento de credenciales, estado de cuenta ni confinamiento de las herramientas del proceso. Solo debe usarse con un backend ya autorizado, no interactivo y bajo admisión/confinamiento cualificados. Los perfiles shipped y el home del usuario no seleccionan ningún método. No se inició Cursor/OpenCode, ni se creó o validó una cuenta.

## Evidencia

Cinco casos seleccionados aprobados con fixtures de proceso locales: intercambio anunciado exigido antes de crear sesión; método no anunciado rechazado; respuesta de autenticación fallida sin mensaje privado en el diagnóstico; método inválido antes de spawn; recorrido soportado sin autenticación. 69 casos fuera de selección, no declarados aprobados. Los procesos son reales pero su servidor ACP es un fixture sintético, no una CLI comercial o un modelo.

Lint focalizado aprobado y catálogo de configuración regenerado normalmente: tres artefactos calculados, dos actualizados con el campo nuevo. README EN/ZH describe defaults, secuencia, fallos y límites. Pares registrados. Tipos host y hooks normales aprobados; bundle final 20,52 kB aprobado; worktree limpio. No se requiere otra guía de ruptura: el campo es opcional y el comportamiento sin authMethod permanece; se conserva la guía de negociación de versión de la entrega anterior.

## Pendiente y rollback

Falta conformance por versión de cada producto, manejo de mecanismos interactivos si el alcance los admite, presupuesto acumulado y admisión/confinamiento OS reales. No se declara Cursor compatible solo por documentar cursor_login, ni OpenCode compatible por tener ACP. WP2.5/WP2.6/G2 continúan abiertos. RC sigue aplazado, DeepSeek excluido, telemetría apagada y RTX2050 preservada.

Omitir authMethod conserva el recorrido anterior; revertir solo este commit y reconstruir subagent-acp retira el intercambio opcional sin borrar cuentas, sesiones, perfiles, homes o pesos. La validación de protocolo de 2dd5e12c33 se conserva.
