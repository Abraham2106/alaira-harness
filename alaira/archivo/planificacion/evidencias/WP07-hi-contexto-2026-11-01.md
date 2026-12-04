# WP07 — Hi en una sesión nueva tampoco cabe en stories260K

Fecha: 2026-11-01, 05:39. Interfaz viva en `http://127.0.0.1:3080/`.

Se eligió `stories260K-f32.gguf` en llama.cpp. Load pasó a Unload en unos 2 s. La sesión anterior marcaba 9,8K tok, así que no se envió ahí.

Una sesión nueva, con el compositor en `Hi`, respondió:

`400 request (8363 tokens) exceeds the available context size (2048 tokens)`

El fallo es el tamaño de la petición del puente, no un texto largo del usuario. Se descargó el modelo. El selector volvió a `Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf` y el botón quedó en Load. El porcentaje no sube: es el mismo límite de 2048 ya anotado.
