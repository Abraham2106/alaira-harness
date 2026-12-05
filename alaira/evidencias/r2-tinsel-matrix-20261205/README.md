# R2: matriz de 12 tareas con Tinsel Alpha

Las doce tareas de `tasks.json` son nuevas y sintéticas. Cubren normalización, filtrado, orden, aritmética, fechas, JSON, prioridades y separación entre instrucciones y datos. Los verificadores son deterministas: texto exacto o un objeto JSON sin campos adicionales. Es una prueba de humo y no un conjunto reservado ni una campaña de promoción.

## Resultado

- Tareas intentadas / respondidas / aprobadas: **12/12/12**.
- R2: **12/12** recibos con auditoría completa; **0** violaciones observadas.
- Inferencia real (N3): **12 tareas**, **12 llamadas** a `stealth/tinsel-alpha` por OpenRouter y DSH.
- Uso completo en **12/12**: **17.909 tokens** (17.834 de entrada + 75 de salida). No se comprobó facturación.
- La matriz usa un perfil de evaluación de texto que no autoriza herramientas. No mide el comportamiento de herramientas de producción. Los controles de denegación y pérdida de auditoría se prueban aparte con el CLI y un modelo de prueba.

`result.json` recoge cada observación, sin claves ni transcripciones. DSH arrancó desde `1685b5d97d63ea2df7483a89f1c658867efba1c3` con los módulos auditados de `3d5874fc525a9e2e0a08d8ffc3cefb8eb3e481bf`, árbol `61dd07b9328a680822257182c71926a3374f91c8`. Linux, Node 24.22.3. Doce runtimes aislados entre sí en carpetas desechables, con un máximo de tres en paralelo, una repetición por tarea, límite de 256 tokens de salida por llamada, sin reintentos, delegación, telemetría ni envío de sesiones.

## Repetir

Con un checkout fuente de DSH con dependencias instaladas y `OPENROUTER_API_KEY` ya presente en el entorno, corré desde la raíz de esta rama:

```sh
ALAIRA_DSH_CHECKOUT=/ruta/al/checkout/dsh \
node --experimental-transform-types --no-warnings alaira/evidencias/r2-tinsel-matrix-20261205/run.mjs
```

El comando imprime solamente resultados resumidos y puede generar un recibo en un archivo nuevo si se define `ALAIRA_R2_RESULT`. No sobrescribe el recibo guardado en Git. La corrida publicada usó el mismo recorrido con una entrada temporal de la clave en memoria.
