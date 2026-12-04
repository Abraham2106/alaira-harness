# Nemotron E4B en Alaira mediante llama.cpp

Objetivo: descargar Nemotron 3.5 Bolt E4B desde Alaira, preparar llama.cpp automáticamente y usarlo en el chat normal. La sesión real produjo dos mensajes durables y las comprobaciones agregadas finales pasaron.

## Implementación

- Marketplace conserva el catálogo online y acceso directo al repositorio oficial NVIDIA. Una variante descargada se reconoce por SHA-256 y ofrece **Use in chat**.
- El backend también evita redescargas de pesos ya registrados y verificados, incluso al eliminar su historial de descargas.
- La activación instala llama.cpp Windows x64 Vulkan desde GitHub oficial, exige digest SHA-256, valida todos los destinos ZIP antes de extraer y conserva el runtime en el directorio de datos de Alaira.
- Servidor nativo propio, dirección loopback, puerto efímero, clave local aleatoria no persistida ni enviada al navegador, una secuencia paralela y auto-fit GPU. Herramientas y sesiones permanecen bajo Harness.
- Adaptador OpenAI local con streaming, herramientas, cancelación, serialización del cambio de modelo y reapertura tras reiniciar Harness. La selección solo se guarda después de una prueba de chat satisfactoria.
- La UI mantiene la organización de Harness y tokens Alaira, informa preparación/descarga del runtime y permite cancelarla. No requiere cuenta ni clave externa.

## Evidencia disponible

- Runtime real b11870: archivo oficial Vulkan de 37.035.796 bytes, SHA-256 `2420f932bad0ca5838f7d5881f213272ae651a3409218bca37f4be8305b24fd3`; extracción y `llama-server.exe --version` aprobadas. Log `.runtime/llamacpp-install-smoke.log`.
- Modelo oficial `nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-4GB`, GGUF Q4_K_M de 6.180.446.208 bytes, SHA-256 `c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612`. El catálogo y POST download reales devolvieron la descarga ya completada sin repetir los pesos: `.runtime/llamacpp-marketplace-real.json`.
- Activación real mediante POST `/activate`: respuesta breve de prueba no vacía y selección `alaira-llamacpp` persistida, 53,35 segundos. `.runtime/llamacpp-activation-real.json`.
- Compilación 7/7 y build:check 2/2 aprobados antes del ajuste final de contexto. El ajuste del contexto pasó el compilador del paquete y se reempaquetó su bundle. La comprobación agregada final posterior al ajuste pasó 2/2 en 143,76 segundos: `.runtime/llamacpp-build-check-final.log`.
- Pruebas focalizadas: 9 archivos, 63 pruebas aprobadas; `.runtime/llamacpp-integrated-tests.log`.

## Ajuste exigido por la prueba real

El primer chat estándar falló porque 9.690 tokens de instrucciones/herramientas superaban el contexto inicial de 2.048. Se elevó el valor predeterminado a 16.384, manteniendo auto-fit GPU y salida máxima 512. No se eliminaron herramientas ni instrucciones para ocultar ese problema. Se reinició el servidor con la selección conservada y se admitió una nueva pregunta sin repetir activación manual. El proceso nativo cargó Nemotron con 16.384 tokens y uso observado de aproximadamente 2.973 MiB de VRAM.

La sesión `session-44a1bf05-7b36-4c48-89c4-d03a9d7f73dc` produjo dos mensajes `assistant/message`, con fuente `alaira-llamacpp` y el UUID del modelo real, chunks de texto, uso de tokens y turnos completados. Evidencia: `.runtime/llamacpp-chat-page-final.json` y `.runtime/llamacpp-chat-projections-final.json`. El primer prompt utilizó 9.692 tokens; ambos turnos sumaron 122,32 segundos de tiempo de inferencia registrado, sin incluir toda la carga inicial.

La calidad no se presenta como verificada: a 17×23 contestó 402 (incorrecto; el resultado es 391), y después respondió un saludo en español afirmando erróneamente estar alojado. Su autodescripción no es evidencia del despliegue: el proveedor, el proceso propio y la ausencia de endpoint externo sí acreditan inferencia local. Se informó al usuario del error aritmético. No se alteraron mensajes para fabricar aciertos ni se ejecutaron herramientas solicitadas por el modelo durante estas pruebas.

## Límites

El control del navegador está deshabilitado en Work durante esta verificación, por lo que las comprobaciones de integración usan las mismas rutas autenticadas de catálogo/selección/sesión que la UI. Las pruebas de interacción de componentes sí pasaron; no hay una captura nueva del flujo final. La RAM libre del equipo es baja y la primera preparación del prompt estándar puede ser lenta. El EXE anterior no se regeneró en este paso. Telemetría y subida de sesiones siguen desactivadas.
