# WP07 — Un fallo no borra las respuestas anteriores

Fecha: 2026-11-01, 07:17. Math calculation session. No se pulsó Load.

En el chat siguen dos turnos completados:

- «17 x 23 cuanto es» → «17 multiplied by 23 is 391.» en 39 s.
- «99 x 2» → «99 multiplied by 2 is 198.» en 14 s.

El turno posterior, «di hola», falló: 8894 tokens contra un contexto de 2048. `PROVIDER_ERROR`. Las dos respuestas anteriores siguen visibles.

Trajectory dice que los turnos del asistente anteriores al cambio los generó el modelo de biblioteca `c9fe6d4a-e124-45e5-a3e3-71e38f727924` (Nemotron) y que la sesión continúa con `88712261-ba6c-4039-9fcc-d8f3e7b5b248` (stories260K de test-models). El selector de esa sesión está en stories260K, con Load.

Al volver a Hola, el selector sigue en el Nemotron, con Load, Full access y Hello!.

7.2 pasa de 88% a 90%. El paquete 7 queda en 94%: (98+90)/2 = 94. El ponderado pasa de 86,9% a 87,0%.
