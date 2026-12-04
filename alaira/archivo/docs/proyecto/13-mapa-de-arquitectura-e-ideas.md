# 13 — Mapa de arquitectura e ideas de origen

Fecha: 2026-11-24. Base de código: `alaira-core` en el commit `c33ab2c`, más el trabajo sin confirmar que se indica en §8.

## 1. Para qué sirve este documento

Responde a dos preguntas para cada pieza de Alaira:

- **Dónde vive y en qué capa**, para quien tenga que cambiarla.
- **De qué idea viene**: del borrador propio, de un trabajo publicado, de una herramienta existente o de una decisión nuestra. Sirve para citar con honestidad y para saber qué se puede discutir con los autores de cada fuente.

Regla de este mapa: solo se atribuye a una fuente lo que los documentos de la suite ya citan. Lo que no tiene fuente se marca como **propio**. Las cifras de los artículos se tomaron de sus resúmenes ([10](10-riesgos-deuda-y-glosario.md)).

## 2. Fuentes

| Id | Fuente | Qué se toma |
|---|---|---|
| S1 | Borrador propio **ALAIRA-HARNESS** (`harness.pdf`, secciones IV–IX) | La tesis, el ciclo de automejora (algoritmo 1), las reglas R1–R5, las invariantes I1–I5, las particiones D_in / D_ho / D_sl y las condiciones C0–C7 (tabla V). Es la especificación principal. |
| S2 | Self-Harness ([arXiv:2606.09498](https://arxiv.org/abs/2606.09498)) | Precedente de mejorar el harness de un modelo fijo midiendo en held-out; su efecto reportado (14–21 puntos en Terminal-Bench 2) sirve de referencia para el cálculo de potencia ([09](09-protocolo-experimental.md)). |
| S3 | Meta-Harness ([arXiv:2603.28052](https://arxiv.org/abs/2603.28052)) | Fuente de método comparada en el reporte del 11 de noviembre. |
| S4 | Agentic Harness Engineering, AHE ([arXiv:2604.25850](https://arxiv.org/abs/2604.25850)) | El "contrato falsable": cada candidato declara su efecto esperado y se contrasta con lo medido. |
| S5 | Hermit ([repositorio](https://github.com/Infini-AI-Lab/hermit), v0.2.0, Apache-2.0) | Como concepto: adaptador versionado en git, manifiesto `learnable` / `fixed` leído desde una raíz inmutable, material de aprendizaje, interfaz Evolver como proponente externo y la comparación none / root / final. |
| S6 | Miller, barras de error en evaluaciones ([arXiv:2411.00640](https://arxiv.org/abs/2411.00640)) | Estadística pareada por tarea: las repeticiones de una misma tarea no son independientes. |
| S7 | Dwork y otros, validación reutilizable ([Science, 2015](https://doi.org/10.1126/science.aaa9375)) | Limitar y presupuestar el acceso a los datos de validación para que sigan siendo válidos. |
| S8 | DeepSeek Harness, DSH (MIT) | El runtime de agentes: perfil `sdk` por JSON-RPC, patches Cordis, herramientas, adaptadores de modelo. |
| S9 | Convenciones GenAI de OpenTelemetry ([intervalos](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-spans.md), [atributos](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/registry/attributes/gen-ai.md)) | Nombres de intervalos y atributos (`invoke_agent`, `gen_ai.*`) para exportar trazas. |
| S10 | LangChain, LangGraph, LangSmith ([LangChain JS](https://reference.langchain.com/javascript/), [LangGraph JS](https://langchain-ai.github.io/langgraphjs/reference/classes/langgraph.CompiledStateGraph.html), [LangSmith con OTel](https://docs.langchain.com/langsmith/trace-with-opentelemetry)) | Proponentes escritos como cadenas o grafos, y visualización de trazas; siempre opcionales. |
| S11 | GEPA, DSPy y otros optimizadores de prompts | Candidatos a proponente externo por el mismo protocolo ([05](05-integraciones.md)); no implementados. |
| S12 | [arc42](https://docs.arc42.org/home/) y el [modelo C4](https://c4model.com/) | Estructura de la documentación de arquitectura ([02](02-arquitectura.md)). |
| S13 | Arquitectura hexagonal (puertos y adaptadores) y principios SOLID | Organización del núcleo en capas con dependencias hacia dentro ([03](03-principios-de-diseno.md)). |

## 3. Vista de anillos

```mermaid
flowchart TB
  subgraph R1["Anillo 1 — núcleo alaira-core (sin DSH, sin npm)"]
    dom["Dominio<br/>reglas, particiones, firmas, eventos"]
    app["Aplicación<br/>ciclo, promoción, evaluación de campaña"]
    ports["Puertos<br/>almacenes, evaluador, proponente, sumideros"]
    adp["Adaptadores<br/>SQLite, git, Docker, archivos"]
    adp --> ports --> app --> dom
  end
  subgraph R2["Anillo 2 — conector y lanzador"]
    host["hosts/dsh-sdk<br/>dsh --profile sdk"]
    launch["launcher<br/>alaira run"]
  end
  subgraph R3["Anillo 3 — fork DSH (delta mínimo)"]
    dsh["DeepSeek Harness<br/>producto y runtime"]
  end
  subgraph OPT["Opcionales"]
    otel["alaira-otel"]
    lc["alaira-langchain"]
  end
  launch --> app
  launch --> host
  host --> dsh
  otel -.-> ports
  lc -.-> ports
```

La flecha significa "depende de". El núcleo no conoce DSH; solo el lanzador, como raíz de composición, nombra adaptadores concretos (ADR-D4). Los paquetes opcionales dependen del núcleo y nunca al revés (ADR-D8), y una prueba lo comprueba.

## 4. Capas y módulos

El mapa ejecutable está en `alaira-core/architecture.json`, y `scripts/check-architecture.mjs` lo verifica en cada `npm run check`, hoy con 0 excepciones (ADR-D5).

| Capa | Módulos | Regla |
|---|---|---|
| Dominio | `schema`, `util`, `protocol/*`, `gate/gate`, `gate/rules`, `profile/*` (salvo adaptadores), `tasks/*` (salvo puertos y adaptadores), `proposer/miner`, `proposer/draft`, `userland/types`, `userland/tool-policy`, `events/catalog`, `events/log`, `events/report` | Funciones puras. Sin E/S, sin reloj ni azar. |
| Puertos | `tasks/ports`, `tasks/evaluation-session`, `proposer/contracts`, `events/*` (sink, journal-bridge), `stores/*` | Interfaces. Cada una tiene suite de contrato en `test/contracts/`. |
| Aplicación | `gate/promote`, `tasks/campaign-evaluator`, `tasks/sealed-checkpoint`, `loop/*` (campaign, explain, merge-plan, sealed-regression…) | Orquesta el dominio; conoce el exterior solo por puertos. |
| Adaptadores | `ledger/*`, `loop/journal`, `loop/loop`, `loop/merge`, `userland/*`, `tasks/{campaign-evidence, catalog, git-snapshot, isolation, native-workspace, runs, runtime-identity, sealed-budget, sealed-runner, verifier-child*}`, `profile/{integrity, profile, worktree}`, `proposer/{worktree, root, container}`, `events/{jsonl-sink, manifest}`, `stores/system-clock`, `hosts/**`, `launcher/**` | Únicos que tocan SQLite, git, Docker, procesos, red o el reloj. |

## 5. Mapa componente → idea

| Componente | Dónde | Capa | Idea de origen | Qué hace Alaira por su cuenta | Estado |
|---|---|---|---|---|---|
| Ciclo de automejora | `loop/campaign.ts`, `loop/loop.ts` | Aplicación (+ vinculación) | S1 (algoritmo 1); S2 y S3 como precedentes | Journal por pasos con reanudación tras caída; paradas por τ_par, presupuesto de tokens y costo no medible | Probado con dobles y con el evaluador SDK sobre runtime guionizado |
| Compuerta R1–R5 | `gate/rules.ts`, `gate/gate.ts` | Dominio | S1 (ecuaciones R1–R5) | Reglas como lista de objetos puros. Ablaciones C1, C4, sin R2 y sin R3 derivadas de la lista (ADR-D10). Prueba de equivalencia con 20 000 casos | Cumplida |
| Particiones D_in / D_ho / D_sl | `tasks/partitions.ts`, `tasks/catalog.ts` | Dominio / adaptador | S1; medir en held-out como S2 | Partición determinista por semilla y digests de catálogo y partición en el manifiesto de corrida | Implementado |
| Presupuesto sellado | `tasks/sealed-checkpoint.ts`, `stores/sealed-budget-store.ts`, `tasks/sealed-budget.ts` | Aplicación / puerto / adaptador | S7 (acceso presupuestado); S1 (checkpoints) | Reserva de un solo uso persistida antes de llamar al modelo; nunca se reembolsa | Implementado; uso real en H4 |
| Regresión sellada y rollback | `loop/sealed-regression.ts`, `gate/promote.ts` | Aplicación | S1 | Decisión independiente sobre observaciones selladas pareadas | Implementado |
| Estadística pareada y condiciones C0–C7 | `protocol/stats.ts`, `protocol/conditions.ts`, `protocol/metrics.ts` | Dominio | S6; S1 (sección VIII, tabla V) | Manifiesto de prerregistro congelado al empezar ([12](12-plantilla-de-prerregistro.md)) | Implementado; experimento en H5 |
| Minero de fallos | `proposer/miner.ts` | Dominio | S1 (firmas φ = (c, q, m) sobre D_in); S5 (material de aprendizaje) | Clasificación acotada por tokens del verificador; nunca toca D_ho ni D_sl | Implementado |
| Contrato del proponente y auditoría | `proposer/contracts.ts`, `proposer/draft.ts` | Puerto / dominio | S4 (contrato falsable) | Borrador JSON con esquema estricto validado contra la política de edición; `explain` contrasta el efecto esperado con el medido | Implementado |
| Manifiesto de superficies Σ y admisión | `profile/manifest.ts`, `profile/admit.ts`, `profile/worktree.ts` | Dominio / adaptador | S5 (`learnable` / `fixed` desde raíz inmutable); S1 (R4) | Admisión pura con resolvedor inyectado; rutas confinadas sin symlinks; presupuesto B | Implementado |
| Integridad del kernel | `profile/integrity.ts` | Adaptador | S1 (el kernel conserva autoridad) | Verificación por digests del artefacto compilado al arrancar | Implementado |
| Worktrees de candidatos y fusión | `proposer/worktree.ts`, `loop/merge.ts`, `loop/merge-plan.ts` | Adaptador / aplicación | S1 (fusionar y revalidar) | Fusión en orden declarado y respaldo al mejor candidato individual | Implementado |
| Raíces separadas y proponente en contenedor | `proposer/root.ts`, `proposer/container.ts` | Adaptador | S5 (Evolver como proponente externo en Linux); S1 (I1–I3) | Contenedor sin red, solo lectura, sin capacidades y con usuario sin privilegios; prueba de canario desde dentro con almacenes reales (ADR-D11) | Probado con Docker; falta la vía al modelo |
| Proponentes LangChain / LangGraph | `packages/alaira-langchain` | Opcional | S10; S11 como alternativas | Cualquier objeto con `invoke()` redacta; nunca decide (ADR-D8) | Parcial: sin versiones fijadas |
| Ledger y marcas | `ledger/ledger.ts`, `ledger/marks.ts`, `stores/ledger-store.ts` | Adaptador / puerto | S1 (ledger) | Cadena de hashes, punta esperada, aceptación y marca en una transacción | Implementado |
| Perfiles y puntero activo | `userland/profile-store.ts`, `userland/pointer.ts`, `stores/profile-store.ts` | Adaptador / puerto | S1 (perfiles por modelo); S5 (adaptador versionado) | Revisiones inmutables por digest; activación atómica con reversión | Implementado |
| Superficies ejecutables (tools, guards, verificadores) | `userland/*` | Adaptador | S1 (tools con pruebas, guards, subagentes verificadores) | Preflight de herramientas aisladas; los guards solo pueden restringir | Implementado |
| Evaluador de campaña | `tasks/campaign-evaluator.ts` | Aplicación | S1 | Huella de comparabilidad (plan, modelo, evaluador); costo por tarea | Implementado |
| Evaluador SDK de DSH | `hosts/dsh-sdk/evaluator.ts`, `runtime.ts`, `jsonrpc.ts` | Adaptador | S8 (`dsh --profile sdk`) | Hogar aislado por evaluación; patches en orden; error que conserva el costo | Implementado |
| Costo completo | `hosts-patches/evaluation-no-delegation.cordis.patch.yml` | Adaptador | Propio, sobre S8 (patches Cordis) | Overlay que desactiva toda delegación, aplicado al final y con su digest en la huella; probado contra el DSH real con un modelo sonda | Cumplido (H2.4) |
| Perfil hacia el runtime | `hosts/dsh-sdk/profile-patch.ts` | Adaptador | Propio, sobre S8 (`personaSuffix` de `system-prompt`) | El perfil viaja como patch del prompt de sistema; se rechaza `{{` | Probado contra el DSH real; **sin commit** (§8) |
| Lanzador | `launcher/*`, `bin/alaira.ts` | Adaptador (raíz de composición) | Propio (ADR-D4) | Bloqueo exclusivo de GPU, configuración validada, manifiesto, informe | Parcial: falta el modelo real |
| Eventos y linaje | `events/*`, `loop/explain.ts` | Dominio / puerto / adaptador | S4 (efecto esperado frente a medido); S12 (trazabilidad documentada) | Eventos saneados derivados del journal; `explain` nombra cada eslabón que falta; informe de 8 secciones (ADR-D6) | Cumplida |
| Exportador OpenTelemetry | `packages/alaira-otel` | Opcional | S9 | Solo loopback por defecto; los intervalos del ejecutor se reconstruyen desde eventos (ADR-D7) | Parcial: sin colector real |
| Reloj e identificadores | `stores/clock.ts`, `stores/system-clock.ts` | Puerto / adaptador | S13 | Regla del verificador que prohíbe leer el reloj o el azar fuera de adaptadores | Cumplida |
| Suites de contrato | `test/contracts/*` | Pruebas | S13 (sustitución de Liskov) | Cada implementación de cada puerto pasa la misma suite; encontró un uso de tokens inventado en el evaluador SDK | Cumplida |

## 6. Ideas propias

Estas piezas no vienen de una fuente citada y conviene presentarlas como aportes del proyecto:

1. **No juzgar sobre cotas inferiores.** Si el costo no es completo, R3 no se evalúa y el ciclo se detiene (`cost_unavailable`). Para que el costo fuera completo hubo que demostrar, contra el runtime real, que la delegación está desactivada.
2. **Modelo sonda.** Un adaptador de modelo determinista que responde con las herramientas y el prompt de sistema que recibe. Convierte "qué ve el agente" en algo comprobable sin GPU.
3. **Canario como prueba de aislamiento.** Una cadena aleatoria plantada en los datos reservados y buscada en eventos, trazas, ledger, informe y dentro del contenedor del proponente.
4. **Eventos que no pueden cambiar decisiones.** Un sumidero que falla se desactiva, y una prueba compara el ledger con y sin sumidero.
5. **Linaje con huecos explícitos.** `explain` nunca rellena un eslabón faltante; lo nombra.
6. **Arquitectura verificada por máquina.** Capas, ciclos, E/S y reloj se comprueban en CI, no por revisión.

## 7. Una ronda, módulo por módulo

| Paso (02 §5.1) | Módulo | Paso del journal | Evento |
|---|---|---|---|
| Evaluar el perfil base en D_in y D_ho | `tasks/campaign-evaluator`, `hosts/dsh-sdk/evaluator` | `cost_start` → `cost_observation` → `evaluate` | `evaluation.started` → `cost.observed` → `evaluation.finished` |
| Minar fallos de D_in | `proposer/miner` | `evidence` | `evidence.mined` |
| Proponer K candidatos | `proposer/contracts` (+ `container`, `draft`) | `propose` | `proposal.started` |
| Admitir y hacer preflight | `profile/admit`, `userland/tool-preflight` | `candidate_preflight` | `preflight.finished` |
| Evaluar cada candidato | `tasks/campaign-evaluator` | `candidate_evaluate` | `evaluation.finished` |
| Decidir | `gate/rules` | `candidate_gate` | `gate.decided` |
| Fusionar y revalidar | `loop/merge` | `merge_build` → `merge_evaluate` → `merge_revalidate` | `merge.started` → `merge.finished` |
| Promover | `gate/promote`, `ledger/marks`, `userland/pointer` | `promotion_intent` → `promote` | `promotion.prepared` → `promotion.committed` |
| Conservar la base | `loop/campaign` | `keep_profile` | `profile.kept` |

## 8. Huecos de trazabilidad

- **El borrador S1 no está en el repositorio.** Vive en `Downloads/harness.pdf`. Conviene copiarlo a `planificacion/` con su fecha, para que las referencias a "sección VIII" o "tabla V" del código se puedan seguir.
- **La correspondencia exacta con I1–I5 falta.** Los documentos citan I1–I5, pero no transcriben su definición. Debe tomarse del borrador ([08](08-seguridad-y-amenazas.md) ya lo señala).
- **Trabajo sin confirmar** en `alaira-core` a la fecha de este mapa:
  - de esta línea de trabajo: `hosts/dsh-sdk/profile-patch.ts`, el modelo sonda actualizado y las pruebas de H2.5;
  - de otra sesión: el evaluador Docker y cambios en `runtime.ts`, `jsonrpc.ts`, `index.ts` e `isolation.ts`.
- **S3 (Meta-Harness)** se cita como fuente de método sin detallar qué idea concreta aporta. Si se presenta públicamente, conviene precisarlo leyendo el artículo.

## 9. Cómo mantener este mapa

- Al añadir un módulo: agregarlo a `architecture.json` (el verificador lo exige) y a la tabla de §5 con su fuente o "propio".
- Al citar una fuente nueva: agregarla a §2 con lo que realmente se toma de ella y enlazarla también en [10](10-riesgos-deuda-y-glosario.md).
- Al cerrar una ADR o una etapa: actualizar la columna de estado con el commit que lo demuestra.
