# Entrega local.3 — 25 de octubre de 2026

## Implementación entregada

- Factory GGUF conectada a Load, con metadatos locales, checksum, contexto y caché por modelo, RTX 2050 y validación nativa antes de registrar un perfil. Reutiliza biblioteca, pool y cola existentes.
- Load/Unload por chat para llama.cpp, Ollama y QVAC. Ollama consulta `/api/ps`, descarga con `keep_alive:0` y confirma ausencia; exige proceso gestionado para garantizar la GPU fijada. QVAC conserva el handle explícito y consulta `getLoadedModelInfo`, con cancelación y límites de tiempo. QVAC usa CPU explícita en este equipo; nunca la integrada.
- Generaciones y cambios de motor comparten la cola de memoria. El modo de dos residentes corresponde a llama.cpp; los cambios entre motores conservan un único motor activo.
- `/chat/use` selecciona y carga en el chat indicado. Biblioteca, marketplace y descarga completada exponen Usar. Sin chat conserva la selección predeterminada existente.
- Autocarga tras descarga desactivada por defecto. Si se activa, el trabajo guarda `useInSessionId` en el registro y el servidor lo ejecuta al completar la verificación; no depende de mantener Ajustes abierto. Los fallos se guardan como `activationError`; la descarga completa y el botón Usar siguen disponibles.
- GGUF multipartes: descarga, reanudación, verificación individual, publicación conjunta, migración y eliminación. Importación Ollama envía todos los blobs y nombres originales al motor.
- Contexto QVAC/Ollama predeterminado 16.384 para admitir las instrucciones de Harness. llama.cpp mantiene el techo 65.536/8.192, adaptado por factory y motor.
- Instalador incorpora Node 24.22.1, QVAC SDK 0.22.0 y llama.cpp b11870 Vulkan verificado; los motores se guardan aparte de los pesos. No incluye los modelos de varios GB. Conserva datos del usuario y atribución DeepSeek Harness MIT. Telemetría y envío de sesiones desactivados.

## Compilación y alcance de la comprobación

El usuario pidió expresamente no ejecutar más tests. No se ejecutaron suites nuevas en esta entrega. Se compilaron los dos paquetes modificados, sus bundles, la interfaz Vite y el lanzador C# x64. No se atribuyen las 89 pruebas anteriores ni las mediciones nativas anteriores a estas integraciones posteriores.

La comprobación agregada anterior detectó una llamada obsoleta de dos argumentos en un fixture de `chat-residency`; se corrigió la firma. No se repitió la comprobación agregada completa ni una instalación limpia. Las nuevas integraciones Ollama/QVAC/multipartes necesitan validación funcional específica antes de declararlas certificadas para cada modelo. La matriz de compatibilidad conserva ese límite.

El servidor actualizado arrancó en http://127.0.0.1:3080/. Las sesiones y pesos existentes se conservaron. Para actualizar la instalación de Windows, cerrar su ventana desde la bandeja y ejecutar el instalador nuevo. El instalador es local y no tiene firma comercial.

## Artefacto

Instalador generado: `dist/Alaira-Harness-0.2.1-rc.3-local.3-Setup.exe`, 581.010.712 bytes. Compresión NSIS zlib completada; registro de tamaño y SHA-256 en `EXE-local3-2026-10-25.json`, con checksum separado junto al EXE. Sin firma comercial. No se ejecutaron tests nuevos ni instalación limpia por instrucción del usuario.
