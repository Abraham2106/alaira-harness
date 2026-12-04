# D7 — Convenciones GenAI de OpenTelemetry para trazas

Fecha: 2026-11-16. Adoptada por el usuario a partir de la propuesta P4 de [docs/proyecto/02-arquitectura.md](../../docs/proyecto/02-arquitectura.md) §9.

## Contexto

ADR-D6 define eventos de campaña. Para verlos en una herramienta de trazas hay que traducirlos a algún esquema. Un esquema propio obliga a escribir un traductor por cada herramienta.

## Fuentes

- [Convenciones GenAI de OpenTelemetry, intervalos](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-spans.md)
- [Registro de atributos GenAI](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/registry/attributes/gen-ai.md)

Consultadas el 2026-11-16. Las convenciones están en estado **Development** y se trasladaron a un repositorio propio.

## Alternativas

1. **Esquema propio.** Control total; ninguna herramienta lo entiende sin traducción.
2. **Convenciones GenAI de OpenTelemetry para lo relativo a modelos, agentes y herramientas, y prefijo `alaira.` para lo propio.** Adoptada.
3. **El esquema de una herramienta concreta** (por ejemplo LangSmith). Ata la observabilidad a un proveedor.

## Decisión

El exportador de trazas (paquete opcional `alaira-otel`) usa:

- `gen_ai.operation.name = chat` para llamadas al modelo, con tokens en ese intervalo.
- `invoke_agent` para el ejecutor y el proponente.
- `execute_tool` para herramientas.
- Atributos `alaira.*` para campaña, ronda, evaluación, tarea, compuerta y promoción.

El exportador fija la versión del esquema que implementa (`schema_url`). Los nombres exactos de atributos se comprueban contra el registro de esa versión al implementar, no contra esta decisión.

**No se registran** argumentos ni resultados de herramientas ni contenido de mensajes, aunque las convenciones lo permitan; ver [04](../../docs/proyecto/04-observabilidad-y-trazabilidad.md) §5.

## Consecuencias

- Las trazas se pueden enviar a cualquier backend compatible con OTLP sin traducción.
- Al cambiar las convenciones habrá que actualizar el exportador; la versión fijada lo hace explícito.
- Como el protocolo SDK de DSH no transporta contexto de traza, los intervalos del ejecutor se reconstruyen a partir de los eventos de sesión y se marcan como reconstruidos.

## Tareas afectadas

Etapa E7b de [06-plan-de-etapas.md](../../docs/proyecto/06-plan-de-etapas.md).

## Evidencia

**Estado: Parcial: cumplida contra un colector local de prueba; falta el colector real y los intervalos `chat` (2026-11-16, alaira-core d0050c1, 867f617).**

- Paquete opcional `packages/alaira-otel`: eventos → trazas OTLP/JSON con jerarquía campaña → ronda → `invoke_agent executor` (marcado como reconstruido), `schema_url` fijado, solo loopback salvo `allowRemote`.
- Prueba en vivo: una campaña del lanzador exporta a un receptor OTLP/HTTP en 127.0.0.1; la traza tiene la jerarquía de 04 §4, un único trace id, eventos de compuerta y promoción, y el canario de las tareas reservadas no aparece.
- Atributos contrastados con fuentes secundarias de las convenciones GenAI (`gen_ai.operation.name = invoke_agent`, nombre de intervalo `invoke_agent {agente}`, `gen_ai.agent.name`); la versión 1.41 separa CLIENT e INTERNAL para `invoke_agent`, y aquí se usa INTERNAL.
- Pendiente: (1) probar contra el OpenTelemetry Collector real (requiere descargar su binario); (2) tokens por llamada al modelo (`chat`), que requieren eventos por llamada desde el anfitrión; (3) revisar la versión fijada frente al registro oficial.

Se considera cumplida cuando, con el exportador activo hacia un colector local, una campaña de prueba aparece como una traza con la jerarquía de [04](../../docs/proyecto/04-observabilidad-y-trazabilidad.md) §4 y la prueba del canario no encuentra contenido reservado en ella.
