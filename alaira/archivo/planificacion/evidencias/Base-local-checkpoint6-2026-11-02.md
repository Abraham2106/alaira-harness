# Base local — checkpoint 6

Implementado: editor QVAC con contexto/salida/temperatura/top-p; oculta controles thinking/cache no soportados. Distingue solicitud, parámetros enviados y lectura nativa no disponible. Identidad de configuración por sesión/proveedor/modelo evita datos cruzados. Ollama no reemplaza contexto nativo desconocido con el solicitado; expone load_duration convertido a ms mientras coincida digest residente.

Comprobación: tipos host/UI y bundles exit 0 antes de observación. React Doctor changed 100/100, cuatro archivos; excluye nuevos no rastreados y no sustituye full anterior 60/100. Sin suites de tests ni comprobación visual del navegador.

Observación real: Ollama portátil 0.40.11, modelo existente alaira-nemotron-e4b-q4:latest, servidor propio iniciado por Alaira con política NVIDIA RTX 2050 fijada. VRAM previa 540/4096 MiB. Carga por chat/use falló al reservar CUDA_Host de 4,291,776,832 bytes. No hubo inferencia ni contexto nativo confirmado. El observador cerró el servidor. Al reanudar no quedaron listeners 3082/11434. Evidencia: Base-local-ollama-2026-11-02.json. No se descargaron pesos ni se cambió a GPU integrada.

Pendiente: resolver carga Ollama con recursos medidos; generalizar sus parámetros/perfiles, validación QVAC, Ornith, backend real LM Studio y revisión visual. Build global iniciado: recuperar handle antes de repetir. Objetivo activo.

## Reintento completado

El usuario liberó RAM durante el reintento. Nemotron en Ollama completó una petición real a través del Harness. Contexto nativo confirmado por `/api/ps`: 16384, antes y después de responder. Preparación completa 26.255 s; preparación del coordinador 24.577 s; primer output observado 12.647 s; petición completa 24.701 s; 99 tokens reportados, tasa efectiva 4.008 tokens/s incluyendo procesamiento del prompt. No es velocidad nativa de decodificación. Duración de carga nativa no disponible en esta observación (`loadMs: null`).

RTX 2050: 642 MiB antes, 2940 MiB cargado, 642 MiB después de Unload. Ollama reportó 2,245,043,158 bytes de VRAM del modelo. Estado final unloaded/canSend=false, servidor cerrado por observador. RAM libre posterior 6,018,332 KiB. Evidencia actual `Base-local-ollama-2026-11-02.json`; fallo original conservado en `Base-local-ollama-primer-intento-2026-11-02.json`. Esto acredita carga/respuesta/descarga, no ejecución de herramientas ni perfiles de Ollama.
