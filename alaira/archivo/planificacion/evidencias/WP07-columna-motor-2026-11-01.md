# WP07 — motor y digest en la tabla de la biblioteca

Fecha: 2026-11-01, 05:23. Interfaz viva en `http://127.0.0.1:3080/`, ajustes → Local models → Library. No se pulsó Use in chat, Remove, Import into Ollama ni Assess.

| Fila | Tamaño | Formato | Motor |
| --- | --- | --- | --- |
| alaira-nemotron-e4b-q4:latest, Downloaded, Q4_K_M | 5.8 GiB | gguf | Ollama |
| stories260K-f32.gguf, probablemente cabe, contexto 2048, KV 1.310.720 | 1.1 MiB | GGUF, Local SHA-256, no publisher source | — |
| Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf, muy ajustado, contexto 65536, KV 1.017.741.312 | 5.8 GiB | GGUF, SHA-256 verified | llama.cpp |
| stories260K-infill-F32.gguf, desconocido | 1.1 MiB | GGUF, SHA-256 verified | — |
| stories260K-f32.gguf, probablemente cabe | 1.1 MiB | GGUF, Local SHA-256, no publisher source | — |

El KV de 1.017.741.312 bytes coincide con la estimación a 65536 hecha sobre la cabecera, sin cargar el modelo.

7.1 pasa de 90% a 92%. El paquete 7 queda en (92+84)/2 = 88%. El ponderado pasa de 85,6% a 85,7%.
