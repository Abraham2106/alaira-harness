# WP08 — plugins de telemetría desactivados

Fecha: 2026-11-01, 05:55. Ajustes → Built-in plugins. Búsqueda `telemetry`. No se cambió ningún interruptor.

Filas visibles:

- `session-telemetry-otel` — Disabled. Feedback-authorized Session logs over byte-bounded OpenTelemetry HTTP requests.
- `product-telemetry-otel` — Disabled. Explicit product usage events exported through OpenTelemetry HTTP logs.

`desktop-product-telemetry` no es una fila aparte: el botón de `product-telemetry-otel` se llama «product-telemetry-otel, include:desktop-product-telemetry, Disabled». El porcentaje no vuelve a subir por la misma fila.
