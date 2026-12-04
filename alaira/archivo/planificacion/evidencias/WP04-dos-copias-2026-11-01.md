# Dos stories260K, un digest, motores aparte — 2026-11-01 12:30

En Library, Details de las dos filas `stories260K-f32.gguf` muestra:

- `.runtime\test-models\stories260K-f32.gguf`
- `.runtime\ruta-ñ-模型\stories260K-f32.gguf`

El registro les asigna el mismo SHA-256 `270cba1bd5109f42`, 1.185.376 bytes y digest local. Las dos son externas. No se unieron en un solo archivo. No se pulsó Use in chat ni Remove.

Storage sigue en `.runtime\alaira-smoke-home\models`. Esa carpeta tiene los GGUF gestionados, nombrados por su SHA-256, y `ollama\blobs`, `manifests`, `manifests-v2` y `metadata`. `llama.cpp` y `ollama.exe` están en `.runtime\alaira-smoke-home\alaira\engines`, fuera de la carpeta de modelos. No se pulsó Save. No es una prueba de unidad extraíble.

4.1 pasa de 92% a 94%. 4.3 pasa de 96% a 98%. Biblioteca, (94+99+98)/3, pasa de 96% a 97%. El ponderado pasa de 89,4% a 89,6%.

El selector sigue en el Nemotron, con Load y Full access.
