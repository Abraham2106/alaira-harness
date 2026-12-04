# Turno de llama.cpp con el Nemotron ya en disco — 1 nov 2026, 03:19

No se descargó nada. El archivo ya estaba en la biblioteca, id `c9fe6d4a-e124-45e5-a3e3-71e38f727924`. Ollama seguía en el puerto 11434, proceso 26764, padre 27864, el harness. No se detuvo.

VRAM antes de cargar: 514 MiB usados, 3449 libres.

En una sesión nueva, Biblioteca → «Use in chat» de `Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf`. El selector pasó a ese archivo, motor llama.cpp, y el control a Unload. VRAM: 3332 MiB usados, 631 libres.

El mensaje «di hola» terminó en «Completed in 28s», 15 tok/s. El texto visible empieza por «Hello! How can I help you today?». Unload devolvió el control a Load y la VRAM a 516 MiB usados, 3447 libres.

stories260K sigue sin poder completar un turno: su contexto declarado es 2048 y la petición de Harness ocupa unos 8367 tokens.
