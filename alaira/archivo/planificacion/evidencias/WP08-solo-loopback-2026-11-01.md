# WP08 — La página solo habla con el bucle local

Fecha: 2026-11-01, 11:03. Hola, Nemotron en Load. No se envió un mensaje.

`performance.getEntriesByType('resource')` devuelve 250 entradas, el tope que conserva el navegador. Las 250 tienen el host `127.0.0.1:3080`. No aparece otro host.

Eso cubre la página, no el proceso del servidor: una búsqueda sigue yendo de ese servidor a Hugging Face, con el texto buscado y sin el inventario. La biblioteca sigue en las cuatro filas de antes y Downloads en 3.

8.1 pasa de 72% a 74%. Entrega pasa de 71% a 72%. El ponderado pasa de 88,5% a 88,6%.
