# WP05 — Autor y cuantizador distintos

Fecha: 2026-11-01, 07:05. Ficha `itlwas/Einstein-v6-7B-Q4_K_M-GGUF`. No se descargó. Downloads siguió en 3.

Source & compatibility muestra:

- License: other
- Revision: 3f2bd9ed560701797a1a22338b9cb32426a5cae3
- Quantization publisher: itlwas
- Original model author: Weyaxi
- Hosting provider: huggingface
- Base models: Weyaxi/Einstein-v6-7B
- Tool calling support: unknown until the engine inspects the installed model.

El autor original y el publicador de la cuantización no son la misma parte. En Qwen coincidían y en Ornith el autor salía Unknown.

5.1 pasa de 93% a 95%. El paquete 5 queda en 92%: (95+94+86)/3 = 91,666, que redondea a 92. El ponderado pasa de 86,6% a 86,8%.
