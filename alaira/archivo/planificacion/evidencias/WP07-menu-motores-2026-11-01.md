# WP07 — menú de modelos agrupado por motor

Fecha: 2026-11-01, 04:59. Interfaz viva en `http://127.0.0.1:3080/`.

El botón «Select model, current Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf» abre un menú y, dentro, la lista de modelos. No se pulsó ninguna fila.

Grupos:

- Ollama local: `alaira-nemotron-e4b-q4:latest`, sin marcar
- QVAC local: `stories260K-f32.gguf`, `Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf`, `stories260K-infill-F32.gguf` y otro `stories260K-f32.gguf`
- llama.cpp local: los mismos cuatro nombres. El Nemotron de este grupo es el único con `aria-checked=true`

Los archivos de `ornith-ai/Ornith-1.5-9B-GGUF` no están en el menú. Al cerrar, el botón siguió en el Nemotron. Downloads siguió en 3.

7.1 pasa de 88% a 90%. El paquete 7 queda en (90+82)/2 = 86%. El ponderado pasa de 84,9% a 85,0%.
