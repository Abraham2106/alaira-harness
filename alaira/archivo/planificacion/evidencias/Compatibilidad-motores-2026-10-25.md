# Compatibilidad comprobada y trabajo pendiente

Cada resultado corresponde a la combinación exacta probada. Importar un archivo o detectar un SDK no demuestra inferencia, y una respuesta de texto no demuestra que todas las herramientas de Harness funcionen.

| Motor | Modelo y formato | Evidencia | Alcance comprobado |
| --- | --- | --- | --- |
| llama.cpp b11870, Vulkan RTX 2050 | Nemotron 3.5 Bolt E4B Q4_K_M, GGUF de archivo único | Load-Unload-real-2026-10-25.json; Contexto-64K-2026-10-25.json | Load, generación de texto en chat, suspensión, reactivación por mensaje, Unload y liberación de VRAM |
| llama.cpp b11870, Vulkan RTX 2050 | stories260K-f32, GGUF de archivo único | Load-Unload-real-2026-10-25.json | Carga después de descargar el modelo anterior; recuperación a caché F16 por dimensiones incompatibles con Q8. No certifica uso como asistente |
| QVAC SDK, CPU | TinyStories 1,2 MB, GGUF de archivo único | QVAC-readiness-2026-10-24.md | Inferencia nativa de 12 deltas, final por límite de tokens y limpieza. No certifica modelos instruct, herramientas ni Load/Unload persistente por chat |
| Ollama v0.40.11, NVIDIA fijada por UUID | Nemotron Q4_K_M, copia del GGUF local | Ollama-real-2026-10-25.json | Importación y respuesta nativa «Hola» aprobadas, 160,542 s incluyendo carga fría; size_vram 2.245.043.158 bytes. No certifica aún el recorrido completo de chat Harness ni Load/Unload persistente |
| Cualquier motor | GGUF multipartes | Pendiente | No se declara soporte funcional por la mera existencia de nombres de partes |

## Fuentes técnicas para la ampliación

llama.cpp carga primero la parte 00001 y resuelve las demás con sus nombres originales en el mismo directorio; comprueba número de partes y metadatos. Los nombres por checksum independientes de la biblioteca actual no pueden pasarse sin más al cargador multipartes. La ampliación debe verificar el conjunto completo antes de publicarlo como seleccionable y conservar la integridad de cada parte.

- [Cargador oficial de modelos de llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/src/llama-model-loader.cpp).
- [Herramienta oficial GGUF split/merge](https://github.com/ggml-org/llama.cpp/blob/master/tools/gguf-split/README.md).
- [Importación de GGUF en Ollama](https://docs.ollama.com/import): distingue archivo único y patrón que incluye todas las partes originales.
- [API de generación de Ollama](https://docs.ollama.com/api/generate): keep_alive controla permanencia y permite descarga explícita con cero.
- [Selección de GPU de Ollama](https://docs.ollama.com/gpu): CUDA_VISIBLE_DEVICES admite UUID; el proceso fijado a la RTX desactiva Vulkan y dispositivos AMD para impedir la selección integrada.

La estimación de memoria permanece orientativa. Ni el tamaño del archivo ni la popularidad son una garantía de compatibilidad o velocidad. La tabla debe actualizarse con resultados reales, no con compatibilidad anunciada por terceros.
