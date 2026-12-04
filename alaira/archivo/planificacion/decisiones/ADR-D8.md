# D8 — LangChain, LangGraph y LangSmith como adaptadores opcionales

Fecha: 2026-11-16. Adoptada por el usuario a partir de la propuesta P5 de [docs/proyecto/02-arquitectura.md](../../docs/proyecto/02-arquitectura.md) §9.

## Contexto

El usuario pidió permitir la integración de herramientas como LangChain. Esas bibliotecas facilitan escribir proponentes y observar llamadas a modelos, pero arrastran muchas dependencias y cambian de interfaz con frecuencia. ADR-D3 exige que el núcleo no tenga dependencias.

## Alternativas

1. **Construir el bucle de campaña sobre LangGraph.** Daría puntos de control y una vista de grafo, pero crearía una segunda fuente de verdad junto al journal y el ledger, y metería una dependencia grande en la parte que el optimizador no debe poder tocar.
2. **Integraciones como adaptadores opcionales en paquetes separados.** Adoptada.
3. **No integrar.** Contradice lo pedido y deja fuera herramientas útiles para proponer y observar.

## Decisión

Regla general: **una integración puede proponer u observar; nunca decide.**

| Herramienta | Papel | Puerto |
|---|---|---|
| LangChain | Proponente escrito como cadena | `ProposerSession` |
| LangGraph | Proponente de varios pasos (diagnosticar, redactar, autocomprobar, emitir) | `ProposerSession` |
| LangSmith | Visualizar trazas vía OpenTelemetry | `CampaignEventSink`, a través de ADR-D7 |

- Cada integración vive en su propio paquete (`alaira-langchain`, `alaira-otel`) que depende del núcleo, nunca al revés.
- Está apagada por defecto; Alaira funciona completo sin ninguna.
- Lo que devuelve un proponente pasa por la misma admisión, pruebas y compuerta que cualquier candidato.
- El estado de un grafo de LangGraph vive solo durante una propuesta; la memoria entre rondas, si se quiere, la entrega el núcleo filtrada a held-in.
- Enviar trazas a LangSmith en la nube saca datos del equipo y va contra el valor por defecto de telemetría apagada: solo se activa de forma explícita, con colector local de redacción delante, y nunca con tareas reservadas.

Detalle en [05-integraciones.md](../../docs/proyecto/05-integraciones.md).

## Consecuencias

- El núcleo sigue pasando `check-imports` con las integraciones instaladas.
- Cada paquete de integración fija versiones exactas y tiene pruebas contra ellas.
- Los adaptadores de proponente deben pasar la suite de contrato de `ProposerSession`.

## Tareas afectadas

Etapa E7b de [06-plan-de-etapas.md](../../docs/proyecto/06-plan-de-etapas.md); riesgo R11.

## Evidencia

**Estado: Parcial: adaptador y validación listos; faltan las pruebas contra versiones fijadas de LangChain/LangGraph (2026-11-16, alaira-core d0050c1, 1873155).**

- Paquete opcional `packages/alaira-langchain`: cualquier objeto con `invoke()` redacta parches a partir de la evidencia held-in y los archivos proyectados; la validación estricta vive en el núcleo (`proposer/draft.ts`) y la comparten el adaptador y el proponente en contenedor.
- El núcleo nunca importa `packages/` (prueba de frontera); `check-imports` sigue limpio.
- Pendiente: instalar versiones exactas de LangChain y LangGraph (descarga de npm) y probar el adaptador contra ellas; ejecutar un proponente LangGraph dentro del contenedor de ADR-D11.

Se considera cumplida con los criterios de [05](../../docs/proyecto/05-integraciones.md) §9.
