# WP07 — Diagnóstico de un turno llama.cpp

Fecha: 2026-11-01, 07:20. Sesión Calcular area de un trapecio. No se pulsó Load.

Request #1, en Trajectory:

- Status: Completed
- Provider: alaira-llamacpp
- Model: c9fe6d4a-e124-45e5-a3e3-71e38f727924 (Nemotron)
- Tool calls: 0
- maxTokens: 8192
- Input: 9686 tok. Cached: 1 tok. Output: 292 tok.
- Total: 57,1 s. TTFT: 24,3 s. Generación: 32,8 s. 8,9 tok/s.

El chat muestra la fórmula del área del trapecio, completada en 57 s. maxTokens 8192 es el tope de esa petición, no el contexto nativo medido del servidor.

Al volver a Hola, el selector sigue en el Nemotron, con Load, Full access y Hello!.

7.2 pasa de 90% a 92%. El paquete 7 queda en 95%: (98+92)/2 = 95. El ponderado pasa de 87,0% a 87,1%.
