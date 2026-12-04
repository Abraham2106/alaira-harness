# Ranking null frente a likes — 2026-11-01 14:25

GET `/api/alaira/local-models/catalog?q=ggml-org/test-model-stories260K` devolvió `ranking: null` en la respuesta y en cada modelo. Los dos hits llevan descargas 36.913 / likes 1 y 30.782 / likes 1, con `ranking: null` en ambos.

GET `/api/alaira/local-models/catalog/files?repo=ggml-org/test-model-stories260K` también devolvió `ranking: null` y 0 evaluaciones.

En el marketplace, la lista muestra ↓ 36,9K y ★ 1 (e ↓ 30,8K / ★ 1 en el infill). Search & privacy dice que descargas y likes indican popularidad, no calidad de benchmark, y que no se afirma un ranking de rendimiento sin evidencia comparable. Downloads siguió en 3. No se pulsó Variants ni Download.

5.3 pasa de 92% a 94%. El marketplace, (99+98+94)/3, pasa de 96% a 97%. El ponderado pasa de 90,3% a 90,4%. Siguen faltando las vistas de ranking por tarea.
