# WP06 — El inventario no sale en la búsqueda

Fecha: 2026-11-01, 10:22. Marketplace. No se descargó nada.

La búsqueda `alaira-inv-1022` produjo un GET sin cuerpo:

`/api/alaira/local-models/catalog?q=alaira-inv-1022`

La URL solo lleva `q`. No aparecen el CPU, la RAM ni la GPU. El resultado en pantalla fue «No models found.» Downloads siguió en 3. El gancho de `fetch` se retiró en el mismo paso.

En el servidor, `searchCatalogue` reenvía a Hugging Face `search`, `filter=gguf`, `sort=downloads`, `direction=-1`, `limit=30` y `full=true`. No adjunta el inventario.

6.1 pasa de 80% a 82%. El paquete de ajuste pasa de 89% a 90%. El ponderado pasa de 88,4% a 88,5%.
