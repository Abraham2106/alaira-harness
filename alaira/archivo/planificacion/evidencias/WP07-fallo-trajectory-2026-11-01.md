# WP07 — Trajectory marca el fallo de Hi

Fecha: 2026-11-01, 09:19. Sesión Hi, Request #1. No se pulsó Load.

Trajectory muestra:

- Status Failed
- Provider alaira-llamacpp
- Tool calls 0
- Error 400: request (8363 tokens) exceeds the available context size (2048 tokens)
- maxTokens 512
- Usage not reported
- Started 2026-11-01 05:39:58.024
- Duration 181 ms

El selector de Hi seguía en stories260K, con Load. Al volver a Hola, el Nemotron sigue en Load y Full access. No quedó ningún modelo residente.

7.2 pasa de 94% a 96%. El paquete 7 queda en 97%: (98+96)/2 = 97. El ponderado pasa de 87,9% a 88,0%.
