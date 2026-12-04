# Alaira — Suite de documentos del proyecto

Fecha: 2026-11-16. Estado: **propuesta para revisión del dueño del proyecto**. Nada de lo que aquí figura como "propuesto" está adoptado hasta que se registre en `planificacion/decisiones/`.

Esta suite dice qué es Alaira, cómo debe estar construido, qué falta para terminarlo y cómo se comprueba que quedó bien. Se escribió leyendo el código y la documentación de los dos repositorios; no se ejecutó código para producirla.

## Cómo leerla

| Si quieres… | Lee |
|---|---|
| Entender el producto y sus límites | [01 — Visión y alcance](01-vision-y-alcance.md) |
| Entender cómo está y cómo debe estar construido | [02 — Arquitectura](02-arquitectura.md) |
| Saber qué reglas sigue el código | [03 — Principios de diseño y código](03-principios-de-diseno.md) |
| Saber qué pasó en una campaña y por qué | [04 — Observabilidad y trazabilidad](04-observabilidad-y-trazabilidad.md) |
| Conectar LangChain, LangGraph, LangSmith, Hermit u otros | [05 — Integraciones](05-integraciones.md) |
| Saber qué hacer ahora y en qué orden | [06 — Plan de etapas](06-plan-de-etapas.md) |
| Saber cuándo algo está terminado | [07 — Calidad y verificación](07-calidad-y-verificacion.md) |
| Conocer las amenazas y sus controles | [08 — Seguridad y amenazas](08-seguridad-y-amenazas.md) |
| Diseñar y reportar el experimento | [09 — Protocolo experimental](09-protocolo-experimental.md) |
| Ver riesgos, deuda y vocabulario | [10 — Riesgos, deuda y glosario](10-riesgos-deuda-y-glosario.md) |
| Escribir las tareas del catálogo | [11 — Diseño del catálogo de tareas](11-diseno-del-catalogo-de-tareas.md) |
| Congelar el plan antes del experimento | [12 — Plantilla de prerregistro](12-plantilla-de-prerregistro.md) |
| Saber dónde vive cada pieza y de qué idea viene | [13 — Mapa de arquitectura e ideas de origen](13-mapa-de-arquitectura-e-ideas.md) |

Orden recomendado para una primera lectura: 01, 02, 06, 07. El resto se consulta al trabajar en su tema.

## Convenciones

Cada afirmación sobre el estado del proyecto lleva una de estas etiquetas:

- **Demostrado**: hay un commit, una prueba o una evidencia en `planificacion/evidencias/` que lo respalda.
- **Implementado**: el código existe, pero solo se probó con dobles de prueba (fixtures) o no se ha ejecutado con un modelo real.
- **Propuesto**: es una recomendación de esta suite; todavía no existe.

Los requisitos usan "debe" para lo obligatorio y "conviene" para lo recomendado. Cada etapa del plan termina con criterios de aceptación que se pueden comprobar con un comando, un archivo o un número.

## Relación con otros documentos

| Documento | Papel | Relación con esta suite |
|---|---|---|
| `planificacion/GOAL-RSI-HIBRIDO-2026-11-15.md` | Objetivo activo y estado de los hitos H0–H6 | Es la fuente de verdad del estado. El plan de etapas (06) lo desarrolla; si discrepan, manda el goal. |
| `planificacion/decisiones/ADR-D1…D11.md` | Decisiones adoptadas | La arquitectura (02) parte de ADR-D3. Las propuestas P1–P8 de esta suite se adoptaron el 2026-11-16 como ADR-D4 a ADR-D11. D5, D6 y D10 están cumplidas; D4, D7, D8, D9 y D11 son parciales (estado y evidencia en cada ADR; mapa en [13](13-mapa-de-arquitectura-e-ideas.md)). |
| `planificacion/evidencias/` | Recibos de lo ejecutado | La matriz de trazabilidad (04 §7) y la definición de terminado (07) dicen qué evidencia hace falta. |
| `docs/specs/00–29` | Especificaciones del plan anterior (olas 0–4) | Siguen siendo válidas como detalle de componentes del fork (drivers, política, UI). Las specs 22–28 describen el ciclo que hoy vive en `alaira-core`; donde contradigan a esta suite, manda esta suite. |
| `planificacion/EXPLICACION-ALAIRA-2026-11-16.md` | Explicación narrativa con diagramas | Lectura introductoria; no es normativa. |
| `alaira-core/README.md`, `deepseek-harness/UPSTREAM.md` | Documentación junto al código | Describen el código tal como está; esta suite describe hacia dónde debe ir. |

## Estado en una página (2026-11-16)

Según el goal activo y la evidencia `H2-inventario-sdk-2026-11-16.md`:

| Hito | Estado | Qué lo respalda |
|---|---|---|
| H0 Resguardar el trabajo y cerrar el merge | Demostrado | Commit `7a472ee504` en `deepseek-harness`, rama `alaira/rsi-h0`; `build:check` aprobado |
| H1 Núcleo sin dependencias de DSH | Demostrado | `alaira-core` en `45f1645`; fork adaptado en `01a4a97ac1`; verificador de imports y suites aprobados |
| H2 Conector por contrato y delta del fork en cero | En curso | Turno de texto, rechazo de ruta y precedencia de patches aprobados con modelo simulado en las etiquetas 0.2.1-rc.3 y 0.2.2-rc.3; quedan 20 archivos de delta |
| H3 Controles con modelo real | Sin empezar | El GGUF de Nemotron existe y su hash coincide con el histórico; no se ha cargado |
| H4 Catálogo de 80 tareas y prerregistro | Sin empezar | Hay 16 tareas propias |
| H5 Experimento | Sin empezar | — |
| H6 Proponente Hermit (opcional) | Sin empezar | — |

Lo que el proyecto todavía **no** ha demostrado: ninguna mejora aceptada con un modelo real. Hasta ahora el ciclo solo ha rechazado candidatos correctamente.

## Mantenimiento de la suite

- Un documento se actualiza en el mismo cambio que altera lo que describe.
- El estado de los hitos se actualiza solo en el goal; aquí se enlaza.
- Cuando una propuesta se adopta, se escribe su ADR y se cambia la etiqueta en el documento que la contiene.
- Si un documento queda obsoleto, se marca arriba con la fecha y el documento que lo sustituye; no se borra.
