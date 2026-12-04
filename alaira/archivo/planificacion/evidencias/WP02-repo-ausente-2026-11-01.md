# WP02 — un repositorio ausente también parece restringido

Fecha: 2026-11-01, 05:25. Interfaz viva en `http://127.0.0.1:3080/`, ajustes → Local models → Marketplace.

Se abrió la ficha `alaira/no-such-repo-gguf`. El catálogo local respondió HTTP 400 con el cuerpo:

`Catalogue HTTP 401: gated/private models may require an external account`

El aviso visible fue el mismo que el de un repositorio gated:

«Hugging Face restricts this repository. Use that provider’s own access. No Alaira or DeepSeek account is required.»

No se pulsó Download. Downloads siguió en 3. La ficha se cerró. El porcentaje no sube: el aviso no distingue un repositorio inexistente de uno restringido.
