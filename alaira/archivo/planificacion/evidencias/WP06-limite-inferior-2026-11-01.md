# WP06 — Motivo del ajuste desconocido

Fecha: 2026-11-01, 07:23. Ficha `itlwas/Einstein-v6-7B-Q4_K_M-GGUF`. No se descargó. Downloads siguió en 3.

La celda de ajuste de `einstein-v6-7b-q4_k_m.gguf` dice Unknown y estima 5,9 GiB. El motivo de la celda dice:

«Advisory lower bound: file size + 20% + 1 GiB runtime. Architecture and context-dependent KV cache are unknown, so enough memory cannot establish fit. Assess a downloaded model with its native engine for a real verdict.»

Esa estimación no es una medición de la RAM ni una promesa de que el modelo cargue. El selector de Hola siguió en el Nemotron, con Load.

6.2 pasa de 94% a 96%. El paquete 6 queda en 88%: (80+96)/2 = 88. El ponderado pasa de 87,1% a 87,2%.
