# WP03 — Contexto configurado con el modelo descargado

Fecha: 2026-11-01. Engines. El botón sigue en Load y la etiqueta en Model unloaded. No se pulsó Load, Stop ni el enlace de instalación.

Source & compatibility del Nemotron muestra:

- archivo bajo `.runtime\alaira-smoke-home\models\`, con el SHA-256 como nombre
- Configured context: 65,536
- Maximum output: 8,192

Eso corrige la nota anterior de que el contexto no aparecía con el botón en Load. Sigue siendo el tope configurado, no una medición de `n_ctx`. 3.3 se queda en 90% porque ese solo paso no mueve el paquete de motores.

QVAC pasó un instante por «Loading…», 0 models y «Official installation», y volvió a Available, 4 models. No se pulsó el enlace. No entra en el porcentaje.
