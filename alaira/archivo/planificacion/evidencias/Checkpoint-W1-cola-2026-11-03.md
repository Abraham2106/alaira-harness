# Checkpoint — cola local compartida

WP1.1 parcial, ejecución directa. G0 anterior queda congelada en168ba8b1a9/tagG0.

`LocalEngineScheduler` extrae el FIFO que estaba en LlamaCppAdapter. La misma instancia ordena llama.cpp, controles y middleware de los otros motores. No implementa todavía el scheduler durable/prioridades de ola2. Mantiene propiedad hasta fin/fallo/cierre del stream; un waiter cancelado no libera al propietario anterior.

ChatResidency usa puertos de memoria y preparación, sin imports concretos de llama.cpp. Continúa reutilizando carga, cancelación y pool existentes. Un readback desconocido pasa a error con envío bloqueado, en vez de presentarse como unloaded.

Comprobaciones: TypeScript del paquete y lint acotado pasaron;31casos iniciales de transporte/cola/chat y18casos finales focalizados pasaron. Logs privados: `.runtime/wbs-w1-local-{types,lint,tests,tests-final}.log`. Son fixtures/transporte SSE local; no certifican GPU. No repetir builds generales hasta cerrar los demás cambios deG1 sin una necesidad concreta.

Integrado como2e7ac93046 con hooks normales. Después se conectó llama.cpp como ModelDriver al registro del perfil web; conformidad con HTTP/SSE local15casos, tipos y bundle pasados. Validación nativa actualizada en `W1-native-context-readback-2026-11-03.json`: registro sin carga, contexto65536 leído de /props, Load/respuesta/UnloadRTX2050, VRAM351→3169→351MiB, cierre limpio y lock liberado. La guardia final contra readback de un endpoint superado se añadió después del smoke y volvió a compilar; no se repitió GPU solo por esa comprobación adicional.

Pendiente: completar registry común de lifecycle y migración de coordinación de chat; resto de WP1.2–1.5. No se afirma G1 ni cierre del objetivo completo. Rollback limitado a los commits de esta extracción/bridge; datos/modelos y lanes ajenos permanecen intactos.
