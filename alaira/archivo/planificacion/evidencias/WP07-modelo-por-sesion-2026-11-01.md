# WP07 — Cada sesión conserva su modelo

Fecha: 2026-11-01, 07:13. No se pulsó Load.

- Hi: selector en `stories260K-f32.gguf`, botón Load, acceso Full access. El turno dice Failed y `PROVIDER_ERROR`: 8363 tokens contra 2048. No contiene Hello!.
- Hola: selector en `Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf`, botón Load, acceso Full access. Contiene Hello! y no el fallo de 8363.

Al volver de Hi a Hola, el Nemotron siguió seleccionado. El modelo de Hi no se reescribió.

7.1 pasa de 96% a 98%. El paquete 7 queda en 93%: (98+88)/2 = 93. El ponderado pasa de 86,8% a 86,9%.
