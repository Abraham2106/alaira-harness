# WP07 — el medidor del chat muestra 65,5K

Fecha: 2026-11-01, 05:41. Sesión Hola, `http://127.0.0.1:3080/`.

El selector sigue en `Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf` y el botón en Load. El medidor abierto dice:

`15% of context used ~9.8K / 65.5K`
`System prompt ~1.5K`
`Tool definitions ~7.2K`
`Messages ~1.9K`

65,5K es el presupuesto configurado del chat, no el `n_ctx` leído de un proceso llama.cpp en marcha. El sistema más las herramientas ya explican por qué stories260K, con 2048 tokens, rechaza incluso `Hi`.

7.2 pasa de 84% a 86%. El paquete 7 pasa de 88% a 89%. El ponderado pasa de 85,7% a 85,8%.
