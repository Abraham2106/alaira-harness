# WP06 — contexto corto y largo del mismo Nemotron

Fecha: 2026-11-01, 05:16. Solo la cabecera del GGUF ya en disco. No se cargó el modelo en llama.cpp ni en la GPU.

Archivo: `Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf`, 6.180.446.208 bytes, arquitectura gemma4, cuantización Q4_K_M. Contexto declarado: 65536.

Inventario en ese momento: RAM disponible 5.917.507.584 bytes. GPU: NVIDIA GeForce RTX 2050, 4.294.967.296 bytes. Política del parche: reserva 512 MiB, fracción KV 0,5, dispositivo el nombre de esa GPU.

- Pedido 16384: contexto 16384, KV 269.058.048 bytes, veredicto «muy ajustado». Sin aviso de reducción.
- Pedido 65536: contexto 65536, KV 1.017.741.312 bytes, veredicto «muy ajustado». Sin aviso de reducción.

La KV no se multiplica por cuatro exactos: hay capas con ventana deslizante. Los dos motivos dicen que es una estimación de memoria, distinta de una medición real, y que no promete velocidad.

6.2 pasa de 92% a 94%. El paquete 6 queda en (78+94)/2 = 86%. El ponderado pasa de 85,5% a 85,6%. No hubo carga nativa en los dos contextos ni un OOM. Sigue faltando un equipo solo con CPU.
