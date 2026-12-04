# Checkpoint 9 — causa y corrección del recorte de salida

Causa comprobada mediante proxy diagnóstico localhost: request/header maxTokens=2048, pero el cuerpo recibido por Ollama max_tokens=67 (32 herramientas, 5 mensajes), final length. El proxy conserva solo metadatos de límites/cantidad/motivo; no prompts ni credenciales. Sin título automático se reprodujo exactamente el mismo corte: evidencia Base-local-ollama-no-title-2026-11-02.json.

SDK instalado api/simple-options.js calcula min(maxTokens, contextWindow - estimateContextTokens(context).tokens - 4096). Esto redujo el límite después de congelar y registrar la petición. No era incapacidad de tool calling del modelo ni streaming nativo.

Corrección acotada en llm-pi-ai/src/adapter.ts: onPayload mantiene el límite explícito de Harness en max_tokens/max_completion_tokens cuando el SDK intenta reducirlo. Sin límite explícito, no cambia defaults. Contexto nativo no cambia; un exceso real lo reporta el proveedor y conserva recuperación existente. No se parcheó node_modules ni agent-loop. Tipos forzados del paquete/grafo aprobados; bundle local regenerado. Un intento de bundle con limpieza eliminó salidas generadas del paquete; se regeneraron inmediatamente con tsc --force y bundle sin limpieza. Comprobación funcional en curso al escribir este checkpoint; no acreditar éxito hasta leer Base-local-ollama-fixed-2026-11-02.json.

## Resultado funcional

Base-local-ollama-fixed-2026-11-02.json: petición completa por Harness contiene tool/call y tool/result, marcador del archivo presente (returnedMarker=true), segundo paso de respuesta normal finishReason=stop, límite solicitado 2048. Última petición 114 tokens, primer output 0.890 s, duración 12.309 s, tasa efectiva 9.262 tokens/s; no confundir estas métricas del último paso con duración total del turno de dos pasos. Carga 18.294 s. RTX 2050 567→2862→567 MiB tras Unload; final unloaded/canSend=false, servidor cerrado. Títulos estuvieron desactivados solo en la comparación aislada y se restauró el overlay al terminar. Endpoint nativo original restaurado. Fallo del límite corregido con evidencia funcional; objetivo general sigue activo.
