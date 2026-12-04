# WP-03 — Respuesta de Ollama dentro de Harness

Medición: 2026-11-01, 02:28 hora local (UTC−6). Harness PID 20780, puerto 3080. No se descargaron pesos. El Ollama anterior era hijo del harness y se detuvo con él antes de este arranque.

## Causa del fallo anterior

Load pedía `num_ctx` 16384. El primer chat de la API compatible con OpenAI usaba el contexto por defecto de Ollama, 4096, y recreaba `llama-server`. Esa segunda inicialización CUDA terminó con `0xc0000409` y el mensaje `shared object initialization failed`. Con la GPU más libre, un chat corto sí recreaba el runner y bajaba el contexto a 4096.

## Cambio

El servidor propio de Ollama ahora arranca con `OLLAMA_CONTEXT_LENGTH` igual a `ollamaContextWindow` (16384). Load y el chat quedan en la misma ventana, así que el primer mensaje no recrea el runner.

## Medición

Modelo ya presente: `alaira-nemotron-e4b-q4:latest`.

| Paso | Resultado |
| --- | --- |
| `engine/start` | HTTP 200, `ownedProcess: true`, no había otro listener |
| Load | HTTP 200, `ready`. `/api/ps`: contexto 16384, `size_vram` 2.245.043.158 |
| Chat directo, 4 tokens | HTTP 200. El contexto siguió en 16384 y la misma `size_vram` |
| `session/prompt` «di hola» | HTTP 200. `turn/end` `kind: completed` |
| Texto del asistente | `Hola! How can I help you today? Let me know if you have a design task, need code help, or anything else!` |
| Unload | HTTP 200, `unloaded` |

VRAM de la RTX 2050: 506 → 2.800 MiB al cargar, 2.858 MiB tras la respuesta, 506 MiB tras Unload.

## Sigue abierto

Tool call y cancelación de un turno Ollama. El contexto medido es 16384, no 65536.
