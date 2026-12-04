# D6 — Eventos de campaña como fuente de observabilidad

Fecha: 2026-11-16. Adoptada por el usuario a partir de la propuesta P3 de [docs/proyecto/02-arquitectura.md](../../docs/proyecto/02-arquitectura.md) §9.

## Contexto

El núcleo no emite eventos ni registros. Para saber qué pasó en una campaña hay que leer el journal y el ledger, que están pensados para recuperación y para decisiones, no para consulta. Cada corrida con modelo real cuesta horas de GPU; repetirla para entender un resultado es caro.

## Alternativas

1. **Instrumentar cada módulo con un SDK de trazas.** Añade dependencias al núcleo y dispersa la instrumentación.
2. **Eventos de dominio publicados por un puerto, con exportadores como adaptadores.** Adoptada.
3. **Seguir leyendo journal y ledger.** No responde dónde se fue el tiempo ni qué pasó dentro de una evaluación.

## Decisión

El núcleo publica eventos de campaña a través del puerto `CampaignEventSink`. El catálogo de eventos, su esquema y sus reglas están en [04-observabilidad-y-trazabilidad.md](../../docs/proyecto/04-observabilidad-y-trazabilidad.md) §3.

- Publicar es síncrono, barato y **nunca lanza**: un fallo de observabilidad no detiene ni altera una campaña.
- Los eventos no son la fuente de verdad de las decisiones; lo es el ledger.
- Los eventos pasan por la misma lista de claves prohibidas que el ledger y se escriben en la raíz del evaluador.
- El sumidero por defecto escribe JSONL local. Trazas, métricas y panel son adaptadores opcionales que leen los eventos.
- Cada campaña escribe además un manifiesto de corrida y produce un informe legible.

## Consecuencias

- El núcleo sigue sin dependencias.
- Hay que mantener un esquema versionado de eventos.
- Hay que comprobar que desactivar el sumidero no cambia ninguna decisión.
- Se habilita la operación `explain(profileDigest)` para reconstruir el linaje de un perfil.

## Tareas afectadas

Etapa E5 de [06-plan-de-etapas.md](../../docs/proyecto/06-plan-de-etapas.md), que se hace antes de H3; brecha B5; deuda D5.

## Evidencia

**Estado: Cumplida en lo que no es OpenTelemetry (2026-11-16, alaira-core 1e0775c, 05178c6).**

- Catálogo, puerto de sumidero protegido, puente con el journal, sumidero JSONL, manifiesto de corrida, `explain(profileDigest)`, esquema y lector del registro, reconstrucción de la secuencia de 02 §5.1 e informe Markdown con las ocho secciones de 04 §8.
- Criterios de 04 §10 demostrados por pruebas: el archivo de eventos valida contra el esquema y reconstruye §5.1 sin problemas; romper el sumidero no cambia ninguna decisión; `explain` devuelve el linaje completo (marca → aceptación → compuerta → evaluaciones → observaciones → diff → auditoría → firma → efecto medido) y nombra cada eslabón que falta; el canario no aparece en eventos, ledger ni informe; el informe se genera sin conexión; sin exportadores no se abre ninguna conexión de red.

Se considera cumplida con los criterios de [04](../../docs/proyecto/04-observabilidad-y-trazabilidad.md) §10, salvo los de OpenTelemetry, que corresponden a ADR-D7.
