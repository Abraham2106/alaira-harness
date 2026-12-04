# La ficha de stories260K no envía el inventario — 2026-11-01 12:15

En Marketplace, la búsqueda `ggml-org/test-model-stories260K` devolvió ese repo y el infill. Se abrió solo la ficha del primero.

La fila visible es `stories260K-f32.gguf`, 1,1 MiB, F32, Unknown, estimación 1,0 GiB, y «sin evaluación disponible». El botón dice Use in chat. No se pulsó. Downloads siguió en 3.

La petición de los archivos es `GET /api/alaira/local-models/catalog/files?repo=ggml-org/test-model-stories260K`. La URL no lleva CPU, RAM ni GPU. El ajuste se calcula en el servidor con el inventario local.

6.1 pasa de 82% a 84%. Ajuste, (84+98)/2, pasa de 90% a 91%. El ponderado pasa de 89,2% a 89,3%.

Settings se cerró. El selector sigue en el Nemotron, con Load y Full access.
