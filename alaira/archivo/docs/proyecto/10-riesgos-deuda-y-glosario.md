# 10 — Riesgos, deuda y glosario

## 1. Registro de riesgos

Probabilidad e impacto: alta (A), media (M), baja (B). Se revisa al cerrar cada etapa.

| # | Riesgo | Prob. | Imp. | Señal temprana | Respuesta | Dueño de la decisión |
|---|---|---|---|---|---|---|
| R1 | El catálogo de tareas no discrimina: el modelo aprueba o falla casi todo | M | A | Baseline de H3 fuera del 30–70 % | Calibrar tareas antes de sellar; no avanzar a H5 | Proyecto |
| R2 | El experimento no cabe en la GPU disponible | A | A | Tiempo por tarea medido en H3 multiplicado por el total de 09 §6 | Palancas de 09 §6; decidir antes del prerregistro | Dueño |
| R3 | El SDK de DSH no permite fijar semilla ni temperatura | A | M | Ya observado en H2 | Fijar en el servidor del modelo; si no, reproducibilidad estadística | Proyecto |
| R4 | El contenedor no puede llegar al modelo sin abrir red | M | A | H2.5 sin solución tras evaluar las tres opciones | Proxy de destino único; como último recurso, evaluar fuera del contenedor solo perfiles sin herramientas nuevas, y decirlo | Dueño |
| R5 | No se puede llevar a cero el delta del fork sin perder controles de seguridad | A | M | Área `core/tools` y `session-controller` sin punto de extensión equivalente | Proponer a upstream; enmendar el goal con excepciones explícitas | Dueño |
| R6 | Upstream cambia el protocolo SDK | M | M | La suite de conformidad falla en una versión nueva | Adaptar `hosts/dsh-sdk`; mantener versiones soportadas declaradas | Proyecto |
| R7 | El proponente con un modelo pequeño no produce candidatos útiles | A | M | Las tres campañas del 13-nov terminaron sin aceptación; una repitió la fuente literal | Control positivo de H3; proponente de varios pasos; proponente externo (H6); un resultado negativo también es válido | Proyecto |
| R8 | Trabajo sin commit o sesiones paralelas que se pisan | M | A | `git status` con cambios al cerrar; commits de otra sesión en los mismos archivos | Una sola sesión escribe en cada repositorio a la vez; commit al cerrar cada paso | Dueño |
| R9 | Fuga de tareas reservadas | B | A | Canario encontrado | Detener; invalidar la partición; regenerarla | Proyecto |
| R10 | Un verificador tiene un hueco y se acepta una trampa | M | A | Perfil aceptado cuyo diff no se corresponde con su efecto esperado | Validación con artefactos tramposos; revisión humana de diffs aceptados | Proyecto |
| R11 | Las integraciones arrastran dependencias al camino crítico | B | M | `check-imports` falla | Paquetes separados; regla de 05 §1 | Proyecto |
| R12 | La documentación de estado se contradice | M | M | Dos documentos con estados distintos del mismo hito | Una sola fuente: el goal | Dueño |
| R13 | Docker Desktop no está disponible o cambia de comportamiento | M | M | La comprobación previa falla | La campaña no arranca; no hay modo sin aislamiento | Proyecto |
| R14 | Refactorizar durante el experimento invalida la comparación | M | A | Cambia la huella del evaluador entre corridas | Regla de congelación de 06 §1 | Proyecto |

## 2. Deuda técnica conocida

Deuda aceptada conscientemente, con el lugar donde se paga. La deuda histórica del fork está en `docs/specs/02-DEUDA.md`.

| # | Deuda | Consecuencia si no se paga | Se paga en |
|---|---|---|---|
| D1 | Composición dentro de un plugin de DSH (`host-start.ts`) | Evaluador y agente comparten proceso | E7a |
| D2 | Capas mezcladas dentro del núcleo | La regla puede acabar dependiendo de la infraestructura | E6 |
| D3 | `loop.ts` y `campaign-evaluator.ts` demasiado grandes | Difíciles de revisar y de cambiar con seguridad | E6 |
| D4 | Sin suites de contrato por puerto | Implementaciones que no son intercambiables | E6 |
| D5 | Sin eventos ni informe | Cada corrida con modelo real es opaca | E5 |
| D6 | Evaluador SDK experimental: huella por rutas, costo incompleto, sin semillas | No sirve aún para el experimento | H2 |
| D7 | 20 archivos de delta en internos de DSH | Conflictos en cada fusión de upstream | H2 |
| D8 | Clasificación de fallos por heurística (palabras clave) | Evidencia poco fiable para el proponente | Tras H3, con trazas reales de causa conocida |
| D9 | Sin memoria de candidatos anteriores para el proponente | Puede repetir propuestas ya rechazadas | Tras H5; con cuidado de no filtrar held-out |
| D10 | Formato heterogéneo en archivos heredados | Revisión más lenta | E6 |
| D11 | Pruebas que exceden el tiempo bajo carga en el fork | Falsos fallos | Registro de inestables (07 §5) |
| D12 | `hosts/dsh-sdk` vive dentro del núcleo | El núcleo cambia al ritmo de DSH | Tras H2 (P6) |
| D13 | Declaraciones de tipos generadas y versionadas en `alaira-core/types/` | Pueden desfasarse | Ya hay comprobación (`sync-types --check`); mantenerla en las puertas |
| D14 | Archivo generado suelto `packages/alaira/task-suite/src/native-workspace.js` | Confusión | Retirarlo en el próximo cambio de ese paquete |
| D15 | `UPSTREAM.md` y `LEEME.md` con versiones base distintas | Confusión sobre la base | Corregir al cerrar H2 |

## 3. Decisiones que necesitan al dueño del proyecto

Puntos donde el trabajo no puede avanzar solo con criterio técnico:

1. **Excepciones al "delta en cero".** Si algún cambio del fork no tiene sustituto, ¿se enmienda el goal o se retira la función?
2. **Presupuesto de GPU del experimento.** Cuántas horas se pueden dedicar, para fijar rondas, repeticiones y tamaño de la partición sellada.
3. **Vía al modelo desde el contenedor.** Qué nivel de restricción es aceptable si la opción más estricta resulta inviable.
4. ~~Adopción de las propuestas P1–P8~~ Resuelta el 2026-11-16: adoptadas como ADR-D4 a ADR-D11.
5. **Activar o no exportadores de red** (LangSmith u otros) alguna vez, dado el valor por defecto de telemetría apagada.
6. **Quién revisa las tareas** antes de sellarlas, para que no sea solo quien construye el ciclo.
7. **Coordinación entre sesiones de trabajo**, para que dos agentes no modifiquen el mismo repositorio a la vez.

## 4. Glosario

| Término | Significado |
|---|---|
| **Ablación** | Variante del experimento que quita una pieza para medir cuánto aporta. |
| **Adaptador** | Código que implementa un puerto contra una tecnología concreta (SQLite, Docker, DSH). |
| **Admisión** | Comprobación de que un diff solo toca superficies editables y cabe en el presupuesto de cambios. |
| **Anfitrión (host)** | El programa que ejecuta al agente y sus herramientas; hoy, DeepSeek Harness. |
| **Baseline / base** | El harness sin modificar y su resultado; el punto de comparación. |
| **Bundle** | En DSH, paquete de configuración y código que se monta en un perfil. |
| **Campaña** | Una ejecución completa del ciclo: varias rondas desde un perfil base. |
| **Canario** | Cadena única puesta en una tarea reservada para detectar si se filtra. |
| **Candidato** | Un cambio propuesto al perfil, expresado como diff. |
| **Compuerta (gate)** | La regla R1–R5 que decide si un candidato se acepta. |
| **Conector** | Los plugins de Alaira dentro de DSH y el evaluador que habla su protocolo. |
| **Cordis** | El marco de plugins sobre el que está hecho DSH. |
| **Delta del fork** | Archivos de DSH que el fork de Alaira modifica respecto a upstream. |
| **Digest** | Hash SHA-256 que identifica un contenido. |
| **DSH** | DeepSeek Harness, el proyecto del que Alaira deriva. |
| **Evaluador** | Componente que ejecuta una tarea con un harness y devuelve resultado y costo. |
| **Evidencia** (del ciclo) | Resumen de fallos de held-in que recibe el proponente. |
| **Evidencia** (del proyecto) | Recibo de que algo se ejecutó y qué resultó, en `planificacion/evidencias/`. |
| **Fallar cerrado** | Ante un dato faltante o un error, rechazar en vez de dejar pasar. |
| **Fixture / doble de prueba** | Sustituto programado de un componente real, para pruebas. |
| **GGUF** | Formato de archivo de pesos de modelo que usa llama.cpp. |
| **Guard** | Regla del harness que limita o corrige el comportamiento del agente. |
| **Harness** | Todo lo que rodea al modelo: instrucciones, skills, herramientas, guards, verificadores y su coordinación. |
| **Held-in** | Tareas que el proponente puede ver (sus fallos) y sobre las que no se permite empeorar. |
| **Held-out** | Tareas que el proponente no ve; la compuerta las usa para exigir que el cambio generalice. |
| **Huella (fingerprint)** | Digest de todo lo que define el comportamiento de un componente. |
| **Inflación** | Diferencia entre la mejora medida en held-out y la medida en la partición sellada. |
| **Invariante** | Propiedad que debe cumplirse siempre (S1–S10 en [08](08-seguridad-y-amenazas.md)). |
| **Journal** | Registro de pasos de una campaña, para reanudar tras una caída. |
| **Ledger** | Registro de decisiones que solo admite añadir, encadenado por hashes. |
| **Linaje** | Recorrido desde un perfil activo hasta lo que motivó cada cambio. |
| **Manifiesto de corrida** | Lista de digests y versiones que identifican una ejecución. |
| **Manifiesto de superficies** | Declaración de qué rutas puede editar un candidato y cuáles son fijas. |
| **Marca de verificación** | Registro, emitido solo por el anfitrión, de que un perfil fue aceptado. |
| **Minero** | Componente que agrupa fallos de held-in en firmas. |
| **Núcleo** | `alaira-core`: la lógica de automejora, sin dependencias. |
| **OTLP** | Protocolo de OpenTelemetry para enviar trazas y métricas. |
| **Partición sellada** | Tareas que nadie ve durante la campaña y que se consultan una vez al final. |
| **Patch** (de Cordis) | Archivo que cambia la configuración de un perfil de DSH; así se aplica un candidato. |
| **Perfil** (de harness) | El conjunto versionado de archivos que define un harness. |
| **Perfil** (de DSH) | Composición con nombre de bundles y patches (`web`, `sdk`, …). |
| **Prerregistro** | Plan de experimento y de análisis fijado antes de ver datos. |
| **Promoción** | Hacer activo un perfil aceptado. |
| **Proponente** | Componente que sugiere candidatos a partir de la evidencia. |
| **Puerto** | Interfaz que el núcleo define y el exterior implementa. |
| **Puntero activo** | Registro durable de qué perfil está en uso. |
| **R1–R5** | Reglas de la compuerta: no empeorar y mejorar algo (R1), cero violaciones (R2), costo bajo el techo (R3), cambios admisibles y pruebas de herramientas en verde (R4), ejecuciones completas (R5). |
| **Raíz de composición** | El único lugar que conoce las implementaciones concretas y las conecta. |
| **Rollback** | Volver el puntero activo a un perfil anterior. |
| **RSI** | Automejora recursiva; aquí, mejorar el harness por propuesta, evaluación y selección, sin tocar pesos. |
| **SDK** (de DSH) | Protocolo JSON-RPC por el que otro proceso maneja un runtime de DSH. |
| **Semilla** | Número que fija la parte aleatoria de una generación o de una partición. |
| **Skill** | Instrucciones empaquetadas que el agente carga para un tipo de tarea. |
| **Suite de conformidad** | Pruebas que una versión de DSH debe pasar para ser soportada. |
| **Suite de contrato** | Pruebas que toda implementación de un puerto debe pasar. |
| **Superficie editable** | Parte del harness que un candidato puede cambiar. |
| **Upstream** | El repositorio original de DeepSeek Harness. |
| **Userland** | Las superficies editables del harness, por oposición a lo que decide. |
| **Verificador** | Comprobación determinista de si el resultado de una tarea es correcto. |
| **Worktree** | Copia de trabajo de Git aislada, donde se materializa un candidato. |

## 5. Fuentes de la suite

**Proyecto:** `planificacion/GOAL-RSI-HIBRIDO-2026-11-15.md`, `planificacion/decisiones/ADR-D3.md`, `planificacion/evidencias/H2-inventario-sdk-2026-11-16.md`, `planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md`, `alaira-core/README.md`, `deepseek-harness/UPSTREAM.md`, `deepseek-harness/docs/architecture.md`, y el código de ambos repositorios al 2026-11-16.

**Arquitectura y documentación:** [arc42](https://docs.arc42.org/home/); [modelo C4](https://c4model.com/); [relación entre ambos](https://faq.arc42.org/questions/B-17/).

**Observabilidad:** [convenciones GenAI de OpenTelemetry, intervalos](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-spans.md); [registro de atributos](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/registry/attributes/gen-ai.md); [LangSmith con OpenTelemetry](https://docs.langchain.com/langsmith/trace-with-opentelemetry); [redacción con colector](https://docs.langchain.com/langsmith/otel-gateway-trace-redaction).

**Integraciones:** [referencia de LangChain JS](https://reference.langchain.com/javascript/); [LangGraph JS](https://langchain-ai.github.io/langgraphjs/reference/classes/langgraph.CompiledStateGraph.html); [Hermit](https://github.com/Infini-AI-Lab/hermit) y su [documentación](https://infini-ai-lab.github.io/hermit/docs/).

**Método:** Self-Harness ([arXiv:2606.09498](https://arxiv.org/abs/2606.09498)); Meta-Harness ([arXiv:2603.28052](https://arxiv.org/abs/2603.28052)); Agentic Harness Engineering ([arXiv:2604.25850](https://arxiv.org/abs/2604.25850)); Miller, barras de error en evaluaciones ([arXiv:2411.00640](https://arxiv.org/abs/2411.00640)); Dwork y otros, validación reutilizable ([Science 2015](https://doi.org/10.1126/science.aaa9375)).

Las cifras de los artículos se tomaron de sus resúmenes. Las interfaces exactas de LangChain, LangGraph y de las convenciones de OpenTelemetry deben verificarse contra la versión que se fije al implementar: cambian con frecuencia y esta suite no fija versiones.
