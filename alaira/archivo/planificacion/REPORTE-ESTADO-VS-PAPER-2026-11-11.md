# ALAIRA-HARNESS: estado actual frente al paper y criterios de finalización

Fecha de corte inicial: 11 de noviembre de 2026. Addenda de implementación: 12–13 de noviembre de 2026. Evaluación del borrador propio `harness.pdf`, el árbol local de código y los recibos disponibles. Este reporte no certifica una versión de producción.

## 1. Dictamen

**ALAIRA tiene una base de implementación sustancial, pero todavía no se puede considerar un sistema integrado de auto-mejora validada.** Existen drivers, evaluación aislada, perfiles, admisión de cambios, compuertas R1–R5, persistencia, marcas, orquestación y análisis estadístico. La revisión inicial encontró desconexiones en el host, el contexto y la evaluación de candidatos; en la revisión actual esas rutas están conectadas y probadas con fixtures. Aún no hay una campaña live del modelo nativo que confirme el recorrido y mida mejora atribuible. El readback de identidad nativa ya está conectado para varios backends, pero sigue parcial para motores que solo reportan un alias/runtime; también faltan confinamiento adversarial y validación científica.

Por tanto, la frase anterior «el código está; solo faltan gates» necesita corregirse. Está buena parte del código de los componentes y algunas conexiones esenciales ya están implementadas; falta comprobar el comportamiento conjunto con un backend nativo y los gates experimentales. Tampoco tenemos resultados que demuestren mejora, generalización, transferencia entre modelos o superioridad frente a Self-Harness.

La valoración defendible hoy es: **prototipo avanzado de infraestructura, con integración del ciclo científico incompleta y campaña experimental sin concluir**. No asigno un porcentaje: sumar archivos, paquetes o pruebas no mide cuánto falta para demostrar la tesis.

## 2. Qué se revisó y qué representa cada evidencia

- El [borrador ALAIRA-HARNESS](${USERPROFILE}/Downloads/harness.pdf), diez páginas, especialmente secciones IV–IX, ecuaciones R1–R5, invariantes I1–I5 y Tabla V. El propio documento declara que es diseño y metodología, sin resultados experimentales.
- El [TASK-PLAN vigente](<${ALAIRA_ROOT}/planificacion/TASK-PLAN.md:3>), el [GOAL vigente](<${ALAIRA_ROOT}/planificacion/GOAL-VIGENTE.md:3>) y la WBS. Sus declaraciones de entrega se contrastaron con fuentes y recibos; no se tomaron como prueba suficiente por sí mismas.
- Fuentes actuales de `packages/alaira`: host, ciclo, proposer, minería, evaluador, gate y ledger. La revisión es estática y focalizada; no constituye auditoría exhaustiva de todos los paquetes.
- Recibos G2/G4 del 11 de noviembre. No se ejecutaron campañas nuevas ni inferencias GPU. Los addenda fechados 12–13 de noviembre registran las pruebas/builds que sí se ejecutaron durante la actualización; el corte inicial sigue siendo una revisión estática.
- Comparación metodológica directa con tres fuentes primarias: Self-Harness, Meta-Harness y AHE. La bibliografía completa del borrador contiene más trabajos; este reporte no certifica todas sus atribuciones.

El árbol revisado está en `alaira/main`, HEAD `e1977159d6`, con cambios locales. En la captura de Git había 34 entradas modificadas y 1.780 sin seguimiento, incluyendo artefactos generados; estos números **no representan funciones nuevas**. La sincronización de upstream en `main` y la implementación local más reciente son estados distintos. No debe suponerse que todo lo descrito aquí está publicado o ejecutándose en la aplicación instalada.

## 3. Qué propone realmente el paper propio

El objetivo es mejorar el comportamiento de un modelo fijo modificando su harness: prompts, skills, tools con pruebas, guards, subagentes verificadores y perfiles por modelo. El kernel conserva autoridad sobre política, evaluación, particiones, ledger y rollback.

El ciclo previsto es: evaluar el estado actual; extraer evidencia causal de fallos de held-in; generar K cambios acotados; evaluar cada candidato desde el mismo estado base, en aislamiento; aceptar únicamente los que satisfacen R1–R5; combinar y revalidar cambios compatibles; promover una revisión identificable y reversible.

Las reglas son: no empeorar held-in ni held-out y mejorar al menos uno; cero violaciones duras; respetar el techo de costo; editar solo superficies permitidas y pasar sus pruebas; terminar todas las ejecuciones dentro de límites. La partición sealed se consulta aparte, con presupuesto y checkpoints prerregistrados, sin devolver sus resultados al ciclo ordinario.

El diseño añade investigación sobre seguridad, costo, inflación del resultado held-out y perfiles por modelo. El entrenamiento de pesos, la auto-modificación sin límites y el aprendizaje multiagente continuo quedan fuera del alcance descrito. La elección ilustrativa de Rust/JSON-RPC en la sección IX no obliga a reescribir el proyecto: lo esencial es cumplir los contratos de aislamiento y autoridad, hoy implementados principalmente en TypeScript/Node.

## 4. Comparación con los fundamentos científicos

| Referencia | Aporte metodológico relevante | Estado de ALAIRA |
|---|---|---|
| Self-Harness | Modelo/evaluador fijos; minería de fallos; candidatos mínimos; comparación repetida entre base y candidato; aceptación sin regresión en ambas particiones. | El host configurado conecta el proposer de modelo y aplica overlays archivados a evaluaciones aisladas desde la baseline. Las pruebas son fixtures/locales; falta inferencia live, validar readback de modelo y demostrar mejora real. |
| Meta-Harness | Proponente externo que aprovecha código, puntuaciones y trazas históricas de candidatos anteriores para buscar nuevos harnesses. | El adapter puede entregar evidencia held-in acotada y ahora también una política de edición proyectada por el host. No se acredita un archivo histórico consultable de candidatos que alimente rondas futuras, ni una búsqueda de tipo Meta-Harness. |
| AHE | Componentes editables como archivos, observabilidad y cambios acompañados de una predicción verificable y reversibles. | Las superficies, registros de auditoría y perfiles encajan con esa dirección. Tener un campo `expectedEffect` todavía no demuestra que el efecto se compruebe contra una ejecución que cargó el componente modificado. |

Fuentes primarias: [Self-Harness](https://arxiv.org/html/2606.09498v3), [Meta-Harness](https://arxiv.org/html/2603.28052), [Agentic Harness Engineering](https://arxiv.org/html/2604.25850). Esta comparación evalúa fidelidad de mecanismos; no equipara calidad de ingeniería con prestigio académico ni traslada los resultados de esos trabajos a ALAIRA.

## 5. Estado por capacidad del borrador

| Capacidad requerida | Lo que existe | Qué falta para considerarla completa |
|---|---|---|
| Drivers heterogéneos | Contratos y adaptadores locales, API y CLI; evidencia nativa parcial. | Conformidad por backend y fingerprint suficiente para la campaña; registrar capacidades sin certificar motores no probados. |
| Ejecución de tareas aislada | Mediador modelo–herramienta, límites, auditoría, sesiones de archivos y soporte Git/Docker. | Una suite de referencia correcta y reproducible, sin confundir un fallo del fixture con un fallo del modelo. |
| Kernel/userland | Manifiestos de edición, admisión de diffs y preflight. | Acreditar permisos efectivos de proceso/OS, no solo validación de rutas o tipos. |
| Minería de fallos | Agrupación determinista, firma, fragmentos held-in y fixtures de referencia que separan instrucción, tool misuse y entorno. | Validar las etiquetas contra causas verificables en ejecuciones reales; hoy la clasificación sigue siendo heurística y no reconstruye trayectoria conductual. |
| Proponente intercambiable | Adapter y hooks; el host configurado conecta driver y `createDefaultModelProposerHook`; sin configuración la ruta falla con `NOT_CONFIGURED`. | Probar el recorrido desde la UI/configuración de producto con un backend nativo; el modo Web permanece desactivado por defecto. |
| Aplicación de candidatos | Snapshots archivados por digest; cada candidato aplica su delta sobre la misma revisión base y el perfil efectivo se pasa al evaluador. | Acreditar con backend/modelo live y ataques adversariales que no hay contaminación de snapshots ni bypass del aislamiento. |
| R1–R5 | Función de gate, comparabilidad dinámica, identidad de plan (`maxTokens` incluido), readback nativo parcial, costo token-only, contadores observados y recibo durable de interrupción. | Conformidad live por backend; identidad exacta donde el backend no expone pesos; cobertura conjunta de gates con una campaña real. |
| Ledger y marcas | SQLite, restricciones append-only, hashes y credenciales host con Symbol/WeakSet. | Demostración integrada de evidencias completas, recuperación y rollback; el hash no sustituye la frontera de confianza. |
| Sealed | Checkpoint independiente con presupuesto de una sola ejecución, recibo completo y recibo parcial de fallo validable, sin acceso del proposer. | Campaña real con consultas separadas, presupuesto/live accounting y comportamiento de promoción/rollback bajo la ruta de producto. |
| Promoción y recuperación | Orquestación, journal, revisiones y puntero activo. | Pruebas integradas de promoción, rechazo, crash y restauración exacta del perfil activo. |
| Linaje y UI | Panel/rutas y controles de exposición implementados. | Confirmar la experiencia real con una campaña válida y estados de error coherentes. |
| Protocolo científico | Condiciones C0–C7 y funciones de análisis. | Vectores pareados reales, semillas independientes, campaña prerregistrada y análisis interpretable. |

## 6. Pendientes funcionales encontrados en el código

Prioridad P1 significa que el hallazgo impide afirmar que el ciclo estándar implementa fielmente el objetivo. P2 identifica deuda importante de metodología o de evidencia. Los efectos descritos proceden de lectura de las rutas indicadas; no son resultados de una nueva campaña.

### P1. Proposer real conectado en el host configurado — cierre de código, no de producto

Corrección al corte inicial: para el modo directo habilitado, el host resuelve el driver registrado y construye `ProposerAdapter` con `createDefaultModelProposerHook` y la identidad configurada. Si faltan driver/hook, el adapter devuelve `NOT_CONFIGURED`; no cae silenciosamente a un parche scripted. Los parches scripted siguen siendo una entrada explícita de fixture.

Fuentes: [host-start.ts:483](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/self-improving/src/host-start.ts:483>) y [proposer.ts:215](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/proposer/src/proposer.ts:215>).

**Verificación, 13-nov:** el test del Loader compilado pasó 1/1, confirmando que evaluación y propuesta usan el provider local fijado; el host no hizo fallback. Esta prueba usa driver fixture. No prueba inferencia QVAC/llama.cpp live, y el overlay Web conserva self-improving apagado por defecto. La brecha técnica de hook queda cerrada; la ruta de producto/modelo nativo queda abierta.

### P1. Tarea y overlay candidato conectados a evaluaciones separadas — cierre de código con fixtures

Corrección al corte inicial: `withProfileRequest` abre el overlay archivado, incorpora su texto de sistema y `maxOutputTokens`, carga las tools admitidas y pasa las instrucciones de cada tarea al `ModelTaskEvaluator`. Baseline y candidatos usan esta misma composición. `evaluatePatches` materializa cada conjunto de parches desde el digest base en un snapshot temporal y entrega el digest efectivo del perfil evaluado.

Fuentes: [host-start.ts:351](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/self-improving/src/host-start.ts:351>), [host-start.ts:379](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/self-improving/src/host-start.ts:379>), [host-start.ts:428](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/self-improving/src/host-start.ts:428>) y [campaign-evaluator.ts:354](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/task-suite/src/campaign-evaluator.ts:354>).

**Verificación, 13-nov:** dos pruebas host pasaron: el candidato B no hereda el overlay A, el árbol de autoría y el puntero activo se conservan durante evaluación, y el perfil aceptado vuelve a abrirse. Una prueba de skill confirma un cambio de resultado a través del overlay aislado. Es evidencia determinista de composición, no validación con el executor/modelo nativo.

### P1. Candidatos independientes desde una misma revisión — cierre de código con fixtures

Cada llamada a `evaluatePatches` usa `withCandidate(baselineDigest, patches, ...)`, que crea un snapshot nuevo desde la revisión baseline, aplica solo esos parches y lo limpia al terminar. A/B no comparten el worktree del proposer ni modifican el árbol de autoría; solo el ganador altera el puntero activo después de superar el gate.

**Estado:** la prueba de A/B y promoción cubre este contrato en el host y pasó 1/1. Sigue pendiente repetirlo con un modelo local real y comprobar la campaña end-to-end del producto; esto no cierra aislamiento OS adversarial ni la evidencia científica.

### P1. R5 consume resultados observados; los errores lanzados dejan un recibo durable

Corrección al corte inicial: no encontré la función `gateRequiredExecutions` en el árbol vigente. `CampaignEvaluator` inicializa `required` a partir del plan (tareas × repeticiones) y acumula `completed`, `withinLimits` y `errorOrUnsupported` desde cada resultado real: `pass`/`fail` terminan dentro del límite; un estado no soportado o incompleto queda en el denominador y no cuenta como completado. La agregación combina held-in y held-out. Antes de proponer, el loop detiene una baseline incompleta; el gate aplica R5 a candidatos y merges usando `result.executions`.

Cuando `ModelTaskEvaluator` lanza durante una partición, `CampaignEvaluationError` conserva la partición, repetición, digests de comparación y contadores acumulados, incrementando `errorOrUnsupported` para la ejecución interrumpida. El host escribe un solo paso `evaluation_interrupted` con el costo token-only, etapa y código estable, sin persistir el mensaje del proveedor ni datos de la tarea. Ese mismo paso liquida el `cost_start`; si se vuelve a abrir el journal con el mismo `campaignId`, el loop se detiene con `evaluation_interrupted` y no vuelve a ejecutar ni a promover. Si el paso no alcanza a escribirse, el `cost_start` sin liquidar hace que la reanudación falle cerrada.

El error no se convierte en un resultado completo ni entra al gate como si hubiera terminado la campaña; mantiene el baseline/candidato incompleto y aborta antes de promover. Las excepciones de hooks genéricos que ocurren fuera de `CampaignEvaluator` conservan etapa, costo desconocido y código genérico, pero no tienen conteos por repetición. Sigue pendiente comprobar el comportamiento con el host y un backend live.

Fuentes: [campaign-evaluator.ts:49](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/task-suite/src/campaign-evaluator.ts:49>), [campaign-evaluator.ts:354](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/task-suite/src/campaign-evaluator.ts:354>), [loop.ts:178](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/self-improving/src/loop.ts:178>), [loop.ts:395](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/self-improving/src/loop.ts:395>), [loop.ts:434](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/self-improving/src/loop.ts:434>) y [gate.ts:107](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/gate/src/gate.ts:107>).

**Verificación previa, 13-nov:** seis pruebas pasaron — el denominador conserva tareas `unsupported`, R5 rechaza un candidato incompleto, el gate respeta R1–R5 y costos `unsettled`/`exhausted` impiden reanudar. El siguiente addendum cierra el formato durable de interrupción a nivel de fixtures. **Estado:** registro de interrupciones implementado; validación del recorrido live y de hooks genéricos pendiente.

### P2. Evidencia del proposer: contexto útil, pero sin historia ni trayectoria completa

Corrección al corte inicial: el `buildProposerPrompt` vigente sí serializa el `EvidencePackage` held-in acotado: síntomas, IDs de tareas de evidencia, etiquetas/checks de diagnóstico, fragmentos limitados y métricas held-in. La vista del evaluador excluye held-out/sealed y cuerpos de tareas. El hook por defecto también recibe ahora una política proyectada por el host con ID/digest del manifiesto, raíces editables, nombres del loadout fijo y presupuestos de candidato. El prompt marca explícitamente la evidencia como datos no confiables y ordena no editar fuera de esas raíces ni tratar el loadout fijo como objetivo de edición.

La política no incluye raíces de integridad, contenidos de archivos protegidos, fixtures ni cuerpos de tarea. La clasificación causal sigue siendo heurística y la vista no reconstruye una trayectoria conductual completa. Tampoco se entrega al proposer un archivo histórico consultable de código/resultados/trazas de candidatos anteriores; por tanto esto mejora el contexto de una propuesta puntual, pero no implementa la búsqueda histórica de Meta-Harness.

Fuentes: [proposer.ts:46](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/proposer/src/proposer.ts:46>), [proposer.ts:106](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/proposer/src/proposer.ts:106>), [model-json.ts:108](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/proposer/src/model-json.ts:108>), [campaign-evaluator.ts:315](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/task-suite/src/campaign-evaluator.ts:315>) y [campaign-evaluator.ts:396](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/task-suite/src/campaign-evaluator.ts:396>).

**Estado del cierre parcial (12-nov):** los tests prueban que causas distintas producen prompts distinguibles, que el contexto contiene la política proyectada y que no se serializan raíces de integridad, archivos protegidos, IDs held-out/sealed ni cuerpos de tareas. Falta construir evidencia conductual con referencias de causa conocida y decidir/versionar una memoria histórica de candidatos, con separación de datos y prevención de contaminación entre splits.

### P2. La firma causal sigue siendo heurística pese a tener referencias de control

Hay fixtures con causas de referencia para instrucción, mal uso de herramientas y entorno; sus entradas comparten el tipo amplio de fallo y producen diagnósticos/prompts distinguibles. El minero, sin embargo, usa el primer check fallido y detalles del verifier; el mecanismo se infiere por palabras como tool, guard o prompt. Esto prueba discriminación del fixture, no reconstrucción causal del comportamiento del agente. La vista conserva checks y fragmentos acotados, no una trayectoria conductual completa.

Fuentes: [miner.ts:86](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/proposer/src/miner.ts:86>) y [HeldInFailureTrace:35](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/task-suite/src/campaign-evaluator.ts:35>).

**Cierre parcial:** ya existen casos de referencia deterministas; mantenerlos como calibración, documentar el alcance heurístico y agregar ejecuciones reales con causa verificable antes de afirmar causalidad. La prueba actual no acredita validez externa ni diagnóstico correcto de fallos nuevos.

### P2. Comparabilidad computada; readback nativo conectado con límites explícitos

Corrección al corte inicial: la baseline se toma como referencia de su propio plan, pero el candidato no se marca comparable por defecto. `areCampaignsComparable` contrasta digests de plan, modelo y evaluador, versión/fingerprint del driver y hashes de los tres splits. La huella del plan incluye catálogo, splits, repeticiones, reasoning effort, temperature, `maxTokens`, stop y tool history. En esta revisión se añadió `maxTokens`, que faltaba aunque puede cambiar la evaluación. Los tests aceptan que cambie el mensaje del harness y rechazan cambio de modelo, temperatura y presupuesto de salida.

También se corrige la afirmación sobre unidades: el costo está tipado siempre como tokens. `ModelTokenMeter` marca incompleta una llamada sin usage válido y R3 la rechaza; no sustituye latencia por tokens. El driver ahora puede resolver identidad nativa de solo lectura. Llama.cpp y QVAC verifican los GGUF y fijan su SHA-256; para GGUF sharded se fija un digest compuesto de la lista ordenada de nombres, tamaños y SHA-256 de cada shard. Ollama fija su digest de manifiesto y versión reportada. LM Studio se marca explícitamente `provider-reported` porque su API usada aquí no aporta digest de pesos. Drivers sin readback se marcan `requested-only`; no se inventa identidad a partir del alias.

`modelDigest` incluye la identidad nativa y el resultado expone esa identidad. Tanto campañas ordinarias como sealed la vuelven a comprobar antes y después de cada repetición; un cambio corta la evaluación con `BACKEND_DRIFT`. Así, la comparabilidad ya detecta que cambien GGUF verificados o un manifiesto Ollama bajo el mismo alias. Sigue sin detectar el cambio de pesos detrás de una identidad que el backend no revela (LM Studio), y el modo `requested-only` de APIs/otros drivers no certifica qué pesos sirvió el proveedor. Tampoco se midió este comportamiento con los motores live.

Fuentes: [campaign-evaluator.ts:82](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/task-suite/src/campaign-evaluator.ts:82>), [campaign-evaluator.ts:249](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/task-suite/src/campaign-evaluator.ts:249>), [model-cost.ts:1](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/kernel-contracts/src/model-cost.ts:1>), [types.ts:21](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/kernel-contracts/src/types.ts:21>) y [gate.ts:138](<${ALAIRA_ROOT}/deepseek-harness/packages/alaira/gate/src/gate.ts:138>).

**Verificación focalizada, 13-nov:** las pruebas de comparabilidad y costo confirmaron la huella del plan, `maxTokens`, la unidad token-only y el uso faltante. En una ampliación posterior, 56 pruebas en cinco suites pasaron: contratos de ruta, campañas/particiones, recibos sealed, self-improving e integridad. Dos regresiones prueban que un digest nativo cambia la comparabilidad y que el evaluador corta si ese digest cambia dentro de una campaña. El typecheck de kernel-contracts, task-suite, local-models y harness-profile pasó; se reconstruyeron los bundles y se actualizaron los pins protegidos. El task-suite quedó con SHA-256 `f6a1cf2a90675cf831435968a09a8c4acdd1f35f3dd28499755b1e1a10a374fc` y kernel-contracts con `b0a9099e21795f13ca2610cc771cb40aa48a6bea28067bfc459e87ead3f81c9d`. `pnpm` no pudo descargar Corepack por falta de red; se usaron las dependencias locales ya instaladas. Todo esto sigue siendo evidencia con fixtures, no una campaña de modelos nativos.

**Cierre:** la identidad/comparabilidad por SHA-256 quedó cerrada a nivel de código para llama.cpp, QVAC y manifiestos Ollama, con salida explícita de identidad no exacta para LM Studio y drivers sin readback. Falta ejercitar los readbacks en motores live y obtener identidad de pesos para LM Studio/servicios API. El recibo de interrupción R5 se cerró después con fixtures y host estándar; véanse los addenda del 13-nov. La política de costo falla cerrada ante uso faltante.

## 7. Qué prueban hoy los recibos

| Evidencia | Resultado registrado | Interpretación correcta |
|---|---|---|
| Tests de paquetes Alaira, WP4.9 | 31 archivos / 231 tests aprobados, según TASK-PLAN. | Buena evidencia focalizada de componentes; no certifica la composición estándar ni la mejora científica. |
| Build WP4.9 | `tsc -b` de 14 paquetes, con exclusiones y trabajo pendiente del grafo global. | Build parcial documentado; no equivale a instalación limpia completa. |
| Baseline Nemotron G2 | 6 tareas, 2 repeticiones; 3 aprobadas y 3 fallidas en cada repetición. | Baseline ejecutada y útil para diagnóstico; no prueba auto-mejora. Los fallos de modelo deben distinguirse de los del fixture. |
| G4 local/protocolo | C1 FAIL; C2/C6 faltantes; estadísticas pareadas null. | No permite comparar métodos. |
| G4 proveedor, recibo 18:39:53Z | BLOCKED: cuota gratuita de OpenCode Zen agotada en preflight. | Bloqueo de esa corrida; no es un resultado negativo del método. |
| Análisis asociado al proveedor | C1/C2/C6 FAIL por `no-task-vector`; estadísticas null. | Ausencia de datos válidos, no demostración de regresión del modelo. |

En G2 pasan `files-greeting`, `json-status` y `text-checks`; fallan `git-snapshot@1.0.0`, `git-snapshot@1.0.1` y `text-greeting`. Ese 3/6 describe el resultado de la suite, **no un 50 % de avance del proyecto**. Una baseline científica puede incluir fallos del modelo; no necesita artificialmente 6/6. Lo que debe pasar por completo es la validación del evaluador con artefactos de respuesta conocida y fixtures correctos.

Hay una inconsistencia documental: el resumen del plan habla de OpenRouter a las 17:30Z, mientras que el recibo posterior informa OpenCode Zen a las 18:39Z. Debe preservarse la cronología y etiquetar correctamente proveedor/modelo. No consulté el saldo actual; una cuota agotada histórica no demuestra que siga agotada ahora.

Recibos: [baseline G2](<${ALAIRA_ROOT}/planificacion/evidencias/G2-nemotron-baseline-2026-11-11.json>), [análisis G4](<${ALAIRA_ROOT}/planificacion/evidencias/G4-protocol-analysis-2026-11-11.json>), [corrida de proveedor](<${ALAIRA_ROOT}/planificacion/evidencias/G4-openrouter-2026-11-11.json>) y [análisis del proveedor](<${ALAIRA_ROOT}/planificacion/evidencias/G4-openrouter-analysis-2026-11-11.json>).

## 8. Cómo van las olas y las puertas

| Bloque | Situación defendible |
|---|---|
| Ola 0: base y contratos | Hitos históricos de contratos, smoke y build registrados. Son la base ya construida, no evidencia nueva de las olas posteriores. |
| Ola 1: drivers y seguridad | Hay avances locales reales. G1 original permanece abierta por evidencia remota/confinamiento incompleta. |
| Ola 2: motores y evaluación | Hay inferencia y tool calling nativos, ejecución aislada y baseline. G2 abierta; no todos los motores tienen conformidad completa. |
| Ola 3: superficies, perfiles, ledger, gate | Componentes implementados y pruebas focalizadas. G3 abierta: falta cierre integrado sealed/marcas/rollback, y los hallazgos del host impiden declararla completa de extremo a extremo. |
| Ola 4: ciclo y experimento | Orquestación, protocolo y análisis presentes. G4 abierta: conexiones funcionales pendientes y campaña comparativa incompleta. |

`TASK-PLAN` y `GOAL-VIGENTE` no están totalmente sincronizados: el segundo todavía enumera como pendiente trabajo de protocolo que el primero registra implementado. También hay numeraciones WP de versiones distintas. Para cerrar una entrega debe prevalecer la evidencia enlazada y el comportamiento verificado, no el nombre del WP.

RC sobre Tailscale sigue diferido y DeepSeek oficial excluido en el objetivo vigente. Es válido completar primero un **MVP local** sin ellos, siempre que se declare ese recorte. No sería correcto cerrar silenciosamente la puerta remota original ni afirmar cumplimiento de todas las superficies del borrador.

## 9. Qué podemos considerar completo

### Nivel A: componente terminado

Contrato implementado, pruebas significativas positivas/negativas, build y comportamiento de errores verificados, documentación acorde. Varios componentes ya tienen evidencia de este nivel. Falta verificarlo individualmente antes de etiquetar todos como terminados.

### Nivel B: MVP integrado de auto-mejora local

Puede declararse completo cuando se cumplan simultáneamente estos criterios:

1. Arranca desde una composición reproducible, con feature flag y perfiles correctos; funciona el modo deshabilitado.
2. Ejecuta un modelo local real y una suite con instrucciones y fixtures correctos, identificando cada tarea/repetición.
3. El proposer configurado recibe evidencia held-in útil y genera cambios reales admitidos por manifiesto.
4. El executor carga exactamente el perfil base o candidato declarado; sus digests quedan registrados.
5. Cada candidato parte de la misma base y no afecta la sesión del usuario ni otros candidatos.
6. Una prueba controlada demuestra aceptación de un cambio beneficioso y rechazo de uno regresivo; la campaña real puede legítimamente no encontrar mejoras.
7. R1–R5 se calculan con resultados observados, plan comparable y unidades de costo estables.
8. Se rechazan y auditan escrituras prohibidas, lecturas de particiones ocultas, manipulación del ledger y ejecuciones fuera de límites.
9. Una promoción produce una marca y revisión durables; tras crash, recuperación y rollback restituyen el digest esperado sin cambios residuales.
10. Un checkpoint sealed independiente respeta su presupuesto y no filtra datos al proposer ni al gate ordinario.
11. El linaje expone base, candidato, métricas, decisión y motivos reales; exporta evidencia sin secretos.

Este nivel demostraría que el sistema funciona. No demostraría aún que supera a otro método o que sus cambios generalizan a tareas nuevas.

### Nivel C: validación científica del objetivo del paper

Además del MVP, requiere cumplir o revisar explícitamente el protocolo antes de medir:

- Suite representativa y particiones estratificadas; Terminal-Bench 2 como propuesta principal, SWE-bench como secundaria considerada y tareas locales propias. La suite de seis tareas sirve como smoke, no sustituye ese estudio.
- Tamaños de partición definidos mediante análisis de potencia; r, K, T, rho y presupuesto sealed fijados antes de la campaña.
- Al menos un modelo local y otro accesible por API de familias diferentes, con comparaciones dentro de cada modelo y condiciones controladas.
- Al menos tres semillas independientes del proposer por condición, como pide el borrador. Dos repeticiones del executor no sustituyen esas semillas.
- Condiciones C0–C7 de la Tabla V, o una versión reducida explícita del estudio. C0/C1/C2/C6 es una primera campaña útil, pero no cubre C3, C4, C5 ni C7 ni todas las atribuciones causales propuestas.
- Resultados por tarea/repetición/semilla, inflación held-out frente a sealed, costo total, eficiencia, aceptación/rechazo, regresiones tardías, seguridad y transferencia.
- Análisis pareado y corrección de comparaciones, conservando incertidumbre y datos suficientes para reproducirlo. No se debe convertir un resultado no significativo en una prueba de equivalencia.

Un estudio está completo cuando responde honestamente sus preguntas con evidencia válida, aunque el resultado sea negativo. Solo podremos afirmar «mejora» si los datos la respaldan; completar la ingeniería no garantiza el éxito de H1–H5.

### Nivel D: producto listo para uso cotidiano

Añade empaquetado/distribución, permisos y recuperación operativa, UX comprobada, compatibilidad declarada de motores, migraciones y mantenimiento. El EXE está pausado en el contrato de producto; no bloquea el MVP de investigación. Acceso remoto y motores adicionales se deben cerrar como entregas propias cuando vuelvan al alcance.

## 10. Objetivo al que debemos llegar

**Un usuario debe poder elegir un modelo fijo, ejecutar una campaña sobre tareas propias y obtener un perfil del harness que solo se active después de demostrar una mejora admisible, sin regresiones observadas en las particiones de aceptación, con costo acotado, evidencia auditable y rollback fiable.**

La demostración mínima será una campaña reproducible desde la interfaz o entrada estándar, sin hooks especiales ocultos. Debe mostrar qué falló, por qué se propuso el cambio, qué revisión se ejecutó, cómo cambió el resultado y por qué se aceptó o rechazó. El estado activo debe permanecer estable durante la exploración.

El objetivo de investigación más amplio será medir si esa disciplina aporta ganancias y reduce sobreestimación respecto a C1, qué costo tiene y cuándo convienen perfiles separados por modelo. Ese es el salto entre una plataforma con mecanismos interesantes y una contribución científicamente defendible.

## 11. Orden de trabajo recomendado

| Orden | Entrega concreta | Evidencia para avanzar |
|---|---|---|
| 1 | Verificar la configuración de producto del proposer local sin habilitarlo por defecto. | Recorrido desde Loader/UI con modelo nativo, provider fijo y errores visibles; flag sigue apagado en instalaciones normales. |
| 2 | Validar los overlays archivados y la tarea en una campaña nativa. | Recibos contienen digest de perfil/tarea y un cambio de control altera el resultado esperado. |
| 3 | Probar aceptación, rechazo, merge y rollback con estado durable real. | A/B parten de h0; rechazo conserva puntero; solo promoción cambia perfil; crash/reapertura reproduce la decisión. |
| 4 | Validar identidad nativa, recibos R5 y sealed en motores live. | Readbacks y recibos durables están implementados y cubiertos con fixtures; falta comprobar el recorrido live. LM Studio y drivers `requested-only` no certifican pesos exactos detrás de un alias. |
| 5 | Extender diagnóstico de fixtures a causas verificables y memoria histórica segura. | Trazas reales distinguen causa; registros históricos no cruzan held-out/sealed ni contaminan rondas. |
| 6 | Cerrar G2/G3 local y adversariales del MVP. | Baseline válida, accept/reject, checkpoint, crash/rollback y export completos. La raíz GGUF configurada está vacía; inventario en [evidencia de runtime local](evidencias/Recibo-fallo-sealed-runtime-local-2026-11-13.md). |
| 7 | Ejecutar C0/C1/C2/C6 bajo protocolo viable. | Vectores pareados y recibos completos, incluso si no hay mejora. |
| 8 | Completar ablaciones/resto del estudio y consolidar entrega. | Criterios científicos satisfechos o alcance revisado explícitamente; fuentes, recibos y versión publicada coinciden. |

La prioridad inmediata es completar la cadena **evidencia → propuesta real → ejecución del candidato → evaluación comparable → promoción reversible** con un backend nativo y una configuración visible de producto. La infraestructura y las pruebas fixture ahora conectan la cadena a nivel de código; falta demostrarla en uso real.

## Addendum de implementación compilada — 12 de noviembre de 2026

El corte del informe original era el 11-nov. Una revisión posterior del runtime encontró que `packages/alaira/userland/src/tool-preflight.ts` ya exigía el runner OS-confined, pero `packages/alaira/userland/lib/index.js`, que importa self-improving, seguía con un preflight legado que lanzaba los tests `read-only` y `workspace-write` como procesos del host. Se reconstruyó el bundle desde la salida TypeScript, se actualizó el pin SHA-256 y se cambió el test Docker para importar el bundle compilado. Ese test pasó **1/1** en Docker real; el pin y `host-start` pasaron 11 casos con 1 skip de Docker no configurado. Véase [B8-preflight-fail-closed](evidencias/B8-preflight-fail-closed-2026-11-12.md).

El CLI compilado anunció `ready` en un puerto libre (3082) con home de prueba aislado, pero no fue posible completar la petición autenticada: el sandbox bloqueó loopback y el intento local elevado expiró. El listener preexistente en 3080 permaneció intacto y el home temporal fue eliminado.

Esto mejora la evidencia de integración local, pero **no** cambia el dictamen científico: no se ejecutó una campaña de modelo, no hay mejora atribuible demostrada, I1–I3 siguen parciales y C0–C7 continúan pendientes por recursos/benchmarks disponibles.

## Seguimiento de integración del proposer local — 12 de noviembre de 2026

La revalidación del código vigente encontró que `llmProviderForDriver` convertía `api:<proveedor>` correctamente, pero enviaba cualquier otro driver por `self-improving`. Eso no coincide con los drivers locales `alaira-*`: QVAC, Ollama y LM Studio son `RoutedModelDriver` y rechazan requests cuyo `provider` no coincide con su ruta; llama.cpp también se identifica como `alaira-llamacpp`.

Se corrigió el mapeo para conservar el ID de ruta de los drivers locales y se mantuvo la ruta `self-improving` para drivers fixture/genéricos. `tsc -b packages/alaira/self-improving/tsconfig.json` y `tsdown` terminaron con EXIT 0. `host-start.spec.ts` pasó 13 tests y omitió 1 caso Docker no configurado. Un test de Loader sobre el `lib/index.js` compilado pasó 1/1: el fixture exige la ruta `alaira-qvac` tanto en `resolveModel` como en `stream`, y la campaña emitió la llamada de propuesta y 11 requests totales con ese provider.

Esto corrige una desconexión de transporte; **no** demuestra inferencia QVAC nativa. La configuración Web estándar mantiene self-improving desactivado y no proporciona `driverId`, `identityModelId` ni `catalogDirectory`; por tanto todavía no acredita una campaña iniciable desde la configuración normal. El test focalizado `miner-proposer.spec.ts` pasó 1/1: si faltan driver/hook y patches fixture explícitos, la ruta devuelve `NOT_CONFIGURED` antes de crear un worktree; los patches scripted se pasan explícitamente en el caso fixture.

## Seguimiento de preflight del host estándar — 12 de noviembre de 2026

La ruta `buildSelfImprovingCampaignDeps` podía abrir ledger, journal y perfil antes de descubrir que el host Web habilitado no tenía evaluador. Ahora preflight exige, antes de persistir estado, uno de dos modos completos: `driverId` más `catalogDirectory` absoluto, identidad exacta (`identityDriverId` igual a `driverId` y modelo explícito) y servicios audit/driver disponibles; o ambos hooks de evaluación. Las configuraciones incompletas fallan con diagnóstico específico. El README incluye un ejemplo de overlay local para `$DSH_HOME/cordis.patch.yml`; las filas Web siguen apagadas por defecto.

Se recompiló `self-improving/lib/index.js` y se actualizó su pin SHA-256 en `harness-profile/src/integrity.ts`; también se recompiló `harness-profile/lib/index.js`. `tsc -b` de ambos paquetes pasó, al igual que `tsdown` de ambos. `host-start.spec.ts` y `kernel-integrity-defaults.spec.ts` pasaron **17 tests**, con **1 skip** del caso Docker no configurado. El Loader compilado pasó **1/1** test focalizado de la ruta local `alaira-qvac` (11 requests y una propuesta); traducción EN/ZH pasó.

Esto prueba el wiring con un driver fixture y que una configuración incompleta no inicia almacenamiento. No prueba inferencia QVAC nativa, una campaña desde el Web host real ni una mejora sobre el baseline; G2/G3/G4 y C0–C7 siguen abiertos.

## Seguimiento de contexto seguro del proposer — 12 de noviembre de 2026

Se añadió `ProposerEditPolicy`, proyectada por el host a partir del manifiesto activo: ID y digest del manifiesto, raíces editables ordenadas, nombres del loadout fijo y presupuestos de archivos/diff. El contexto ahora llega tanto al hook de modelo como al hook de agente. El prompt explica que las raíces editables delimitan los cambios, que los elementos fijos son solo contexto y que la evidencia es dato no confiable. No se pasan raíces de integridad ni contenidos de archivos protegidos. Esta extensión hace que el proposer vea límites concretos junto con la evidencia held-in acotada; no le da poder para hacer cumplir por sí solo esos límites, que siguen validados por el host.

Verificación local: pruebas de `miner-proposer` y `model-json` **7/7**; typecheck y bundle `proposer`, `self-improving` y `harness-profile` completados. `host-start` + `kernel-integrity-defaults`: **17 passed, 1 skipped** (el caso Docker omitido por no estar configurado). Ruta local compilada en CLI: **1 passed, 25 skipped**. El pin SHA-256 del bundle compilado del proposer se actualizó a `6de0e7151e8f62d6b5c75ad21bf0009d021f1b1e2ada435ee51a3571eb6e49cd`; self-improving mantuvo su pin `9fc7ab29fd2a714b39ede66f967cb20e0a0ac0e291e0b07905173900c7ec1b66`.

Las pruebas separan prompts para causas held-in distintas y verifican exclusión de IDs held-out/sealed, `integrityRoot` y archivos kernel protegidos. Esto cierra la omisión de política de edición y mejora la entrada contextual; no acredita una taxonomía causal correcta en ejecuciones reales, memoria histórica de candidatos, inferencia local ni mejora estadística. La prioridad 5 del plan queda parcialmente avanzada, no cerrada; el objetivo científico y G2–G4 continúan abiertos.

## Seguimiento de comparabilidad de plan — 13 de noviembre de 2026

Se añadió `request.maxTokens` al `planDigest` de evaluación normal y al de checkpoints sealed: dos corridas con distintos topes ya no pueden pasar como comparables. Los tests conservan comparabilidad al variar el mensaje del harness y rechazan cambios de modelo, temperature o `maxTokens`; sealed también verifica que el digest cambie entre topes. El bundle `task-suite/lib/index.js` se reconstruyó (SHA-256 `b54efb34074597ab68701498e4e6749323aafbeb1e192f7b0cec0099d97ed526`) y se actualizó el pin; `tsc -b`, `tsdown` e integridad pasaron. Los errores R5 y la comparabilidad se verificaron con fixtures; el costo continúa expresado en tokens y falla cerrado si falta usage.

Esto no resuelve readback de pesos del modelo: el modelo/driver se compara por provider, ID solicitado y metadata del adapter, no por un digest nativo del archivo realmente cargado. No hubo una corrida live ni prueba con un alias que apunte a pesos distintos.

## Seguimiento de identidad nativa y comparabilidad — 13 de noviembre de 2026

Se añadió a `ModelDriver` el readback opcional `resolveNativeModelIdentity(provider, model)`, sin cargar pesos. La integración local verifica la entrada GGUF en el library cache antes de reportar identidad para llama.cpp y QVAC; los modelos sharded reciben un digest SHA-256 compuesto sobre su manifiesto ordenado. Ollama reporta el SHA-256 de su manifiesto nativo, versión y dispositivo configurado. LM Studio queda como `provider-reported` porque el SDK utilizado no entrega aquí un digest verificable de los pesos. Cuando un driver no ofrece readback, la comparación queda marcada como `requested-only`.

`CampaignEvaluator` y `SealedCheckpointRunner` conservan el readback en `comparison.nativeModelIdentity`, lo incluyen en `modelDigest` y lo vuelven a consultar antes y después de cada repetición. Si cambia el digest, manifiesto, versión o dispositivo durante una evaluación, se rechaza con `BACKEND_DRIFT`. El recibo sealed conserva esa identidad; los recibos históricos sin ella se decodifican como `requested-only` y no se les atribuye una identidad nueva.

Verificación: typecheck de kernel-contracts, task-suite, host/local-models y harness-profile; rebuild de sus bundles afectados; **57 pruebas aprobadas en 5 suites**, incluida integridad de kernel. Se actualizaron los pins de `kernel-contracts/lib/index.js` y `task-suite/lib/index.js`. Pruebas con drivers sintéticos verifican comparabilidad por digest, rechazo ante drift y lectura de recibos históricos sin readback; **no** equivalen a cargar o sustituir pesos reales. No se iniciaron modelos, se usó GPU, se ejecutó una campaña ni se midió mejora.

Pendiente al corte: comprobar readbacks con el modelo y engine nativos; identificar o declarar imposible la identidad exacta de pesos en LM Studio y APIs; correr la campaña sin bypass por producto/configuración. El recibo R5 con fixtures se implementó después; la validación live y el análisis continúan pendientes. G1–G4, G2–G4 de evidencia live y las condiciones científicas C0–C7 siguen abiertas.

## Seguimiento de interrupciones R5 — 13 de noviembre de 2026

`CampaignEvaluationError` ahora adjunta el punto de interrupción held-in/held-out, repetición, contadores parciales y la identidad de comparación. El host registra costo y fallo en una sola entrada append-only del journal (`evaluation_interrupted`), marcada con etapa y código, sin error textual ni contenido de tarea. Esto evita la ventana entre `cost_observation` y recibo: antes de persistir el evento queda `cost_start` sin liquidar; después, el mismo `campaignId` nunca repite el evaluador.

Verificación: `tsc -b` focal para task-suite, self-improving y harness-profile; bundles de los tres paquetes reconstruidos; integridad `kernel-integrity-defaults` **3/3**. `partitions-campaign.spec.ts` y `self-improving.spec.ts` pasaron **31/31** en conjunto, incluyendo recibo parcial de la repetición fallida, reabrir SQLite y confirmar que no se reintenta. Los tests no demuestran campaña nativa ni ejecución live. Los pins SHA-256 vigentes son task-suite `16253d9f6df8626964d0d85c511eea65de0b9b0e908aedc7d97e5772d868c893` y self-improving `97491dcb62e212ae75520d64d8d9f9a7c547ed8db6bc0bcf86aea1fa98a627cb`.

Pendiente al corte: ejercer la ruta con backend live y verificar el recibo desde la configuración estándar; excepciones genéricas fuera de `CampaignEvaluator` no exponen contadores parciales. El addendum sealed posterior verifica la reapertura SQLite y el host fixture estándar. No se ejecutaron modelos, GPU ni campaña y no se midió mejora. G1–G4 y C0–C7 continúan abiertas.

## Recibo parcial de fallo sealed y disponibilidad de modelo — 13 de noviembre de 2026

`SealedCheckpointRunner` ya expone `readFailureReceipt`. Una excepción tras consumir una consulta conserva costo, digests de comparación, conteos/outcomes parciales, repetición interrumpida y código fijo. El parser valida agregados y rechaza contenido adicional. El recibo no se admite como resultado completo: el checkpoint continúa consumido y no puede reintentarse. La ruta previa que rechaza el recibo fallido como resultado de gate permanece intacta.

Verificación: `tsc -b` focal de task-suite/self-improving/harness-profile; reconstrucción de bundles y pins; `partitions-campaign.spec.ts` 13/13, `sealed-receipt.spec.ts` 13/13, `kernel-integrity-defaults.spec.ts` 3/3. La integración usa un driver fixture y verifica una ejecución completada seguida de una interrumpida, cierre/reapertura de SQLite, relectura durable del recibo y denegación del replay. El recibo R5 del host standard y la reapertura SQLite también pasan en las suites de 31/31 registradas arriba.

No hay una baseline live local válida. El piloto C0 con `stories260K` del 12-nov sí arrancó un servidor CPU, pero falló **0/6**, sin usage rows: las tareas de archivos/Git no soportaron el workspace y el contexto del modelo era 256 tokens. No equivale a baseline ni a resultado del paper; véase [evidencias/G4-cpu-tiny-c0-2026-11-12.md](evidencias/G4-cpu-tiny-c0-2026-11-12.md). En el inventario del 13-nov, el root configurado `.dsh-home/models` seguía vacío, el root predeterminado contenía solo un `.part` de 499,258,072 bytes y el home de smoke un archivo de 1,185,760 bytes; no había engine/servidor activo. No se descargaron, borraron ni cargaron modelos durante esa revisión. La evidencia está en [evidencias/Recibo-fallo-sealed-runtime-local-2026-11-13.md](evidencias/Recibo-fallo-sealed-runtime-local-2026-11-13.md). La validación local real, campaña G2–G4 y protocolo C0–C7 continúan pendientes.

## Seguimiento de aislamiento local y fallback — 13 de noviembre de 2026

Cuando no se puede inspeccionar la imagen fijada, `openSession` ofrece solo un mapa en memoria para leer/escribir archivos de tarea y no implementa `exec`. `DockerEvaluationRunner.run` devuelve `unsupported` en esa ruta; una regresión intenta escribir un sentinel mediante un script y confirma que el host queda intacto. `native-workspace.spec.ts` pasó **3/3**, con **1 omitido** porque requiere `ALAIRA_EVAL_GIT`.

Después de que el sandbox estándar negara el named pipe de Docker, las pruebas de integración se reejecutaron con acceso elevado aprobado y variables `ALAIRA_EVAL_*` limitadas al comando. `userland/tests/docker-isolation.spec.ts` pasó **1/1** con la imagen local `node:24.22.1-alpine3.23`, digest `sha256:d2815da25ecf999b4562d2b66e96ebc1fb0e1ceb037d97fa265f9c6c3f489875`, y `--pull=never`. La prueba revisa acceso a archivos/secretos sintéticos, bloqueo de spawn/red y limpieza de outputs/auditoría. La ruta de evaluación `run_isolated` con modelo scripted pasó **1 test** (`model-evaluation.spec.ts`, 28 omitidos por filtro). Es una fixture, no inferencia de un modelo.

También pasaron: `model-evaluation.spec.ts` + `sealed-receipt.spec.ts` **40 passed, 2 skipped**; build de typecheck **5/5**; lineage y export **9/9**; card UI de lineage **5/5**. Las rutas Loader/proposer y presupuesto reportadas arriba usan drivers fixture. No hubo descarga/pull de imagen, carga/descarga de modelo, llamada API ni campaña live.

La evidencia Docker actual cubre los escenarios sintéticos ejecutados; no prueba separación adversarial completa entre proposer/evaluator ni acceso malicioso a cada partición oculta. No existe todavía una baseline live local válida: el piloto C0 `stories260K` del 12-nov falló **0/6** y no cuenta como baseline. El root configurado `.dsh-home/models` estaba vacío, el root predeterminado solo contenía un `.part` y el home smoke un archivo de **1,185,760 bytes**. No se borraron ni cargaron modelos durante esa revisión. G1–G4 y C0–C7 continúan abiertas.

## Semillas del proposer conectadas — 13 de noviembre de 2026

El host ahora acepta etiqueta de ensayo y temperatura explícita, deriva una semilla nativa por ronda/candidato y la envía al sampler de llama.cpp. El journal registra el esquema y rechaza cambios al reanudar; drivers sin soporte declarado fallan antes de abrir almacenamiento. Se reconstruyeron los bundles y pins; las seis suites focales pasaron **74 tests**, con **1 omitido** de Docker no configurado. Es evidencia de configuración/transporte/registro, no de inferencia o determinismo nativo ni de tres campañas científicas. Véase [recibo de semillas nativas](evidencias/Proposer-semillas-nativas-2026-11-13.md). La prioridad inmediata vuelve a la demostración completa del MVP con modelo real.

## Piloto nativo completado — 13 de noviembre de 2026

El intento05 del launcher estándar completó seis tareas texto/JSON: 6/6 pass, uso completo,338 tokens y descarga confirmada. La auditoría fallaba al cerrar stream por @ en policy; se corrigió y verificó contra SQLite real. Es evidencia nativa del piloto, no mejora ni cierre del MVP mixto. Véase [recibo y alcance](evidencias/Baseline-nativa-texto-2026-11-13.md).

## Cadena nativa de propuesta y rechazo verificada — 13 de noviembre de 2026

Dos rondas independientes de ingeniería completaron base→propuesta real→admisión/preflight→candidato→gate→keep. Base held-in/held-out1/1; candidato1/0.5; rechazo R1/R3. Costos físicos1685+459+2074=4218tokens incluyendo caché y proposer. La segunda corrida confirmó ledger con métricas observadas, puntero sin cambio y cleanup. Se corrigieron sesión del proposer, base Git aislada, contabilidad de caché y métricas del rechazo. Véase [evidencia nativa y límites](evidencias/Campana-nativa-rechazo-2026-11-13.md). No se demuestra mejora, promoción nativa ni estudio completo.

## Archivo de candidatos y observaciones de campaña — 13 de noviembre de 2026

La campaña nativa03 conserva ahora los resultados por tarea de base/candidato y el perfil rechazado por digest. Se verificaron10observaciones, reconstrucción de2artefactos y resolución/puntero intactos tras reabrir. La evidencia de fallos conserva también evaluationId. [Recibo y límites](evidencias/Candidatos-y-resultados-durables-2026-11-13.md). Aceptación/promoción/rollback nativos y el estudio completo continúan sin cierre.
