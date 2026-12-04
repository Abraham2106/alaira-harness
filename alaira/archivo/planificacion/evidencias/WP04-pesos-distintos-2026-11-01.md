# Pesos distintos y Ollama sin dueño — 1 nov 2026, 04:04

En la biblioteca, Locate again de la copia externa `b0c9e8fd…` recibió la ruta del infill ya en disco. El SHA-256 del infill no es el de stories260K. La interfaz mostró: «These weights differ from the registered model; add them as a new model instead». La ruta siguió terminando en `stories260K-f32.gguf`, el digest siguió en `270cba1b…d256d` y el selector siguió en el Nemotron.

`OllamaLifecycle.stop()` sin un proceso propio lanzado por esa instancia respondió: «Ollama is not owned by this application; stop it using its own application». No se llamó a Stop en el panel. El proceso 35720 sigue escuchando en 11434 y su padre sigue siendo 28740.

Siguen fuera la instalación oficial y un puerto ocupado por un proceso que Alaira no arrancó.
