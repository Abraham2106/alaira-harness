# Alaira: harness autoevolutivo sobre principios de sistema operativo

Fecha: 2 de noviembre de 2026. Estado: plan de arquitectura y de acción; nada de esto está implementado. Complementa [mejora continua del harness por modelo](arquitectura-self-improving-alaira-2026-11-02.md), que ya fija la metodología de evaluación; este documento añade la clasificación, los principios de SO tomados de Octopus, el mapeo a Cordis y las fases de implementación.

Fuentes revisadas: [Self-Harness v1](<${USERPROFILE}/Downloads/2606.09498v1.pdf>) (Zhang et al., arXiv 2606.09498), el [README](https://github.com/miuuyy/Octopus-SI-OS) y la [arquitectura](https://github.com/miuuyy/Octopus-SI-OS/blob/main/docs/architecture.md) y [escenarios](https://github.com/miuuyy/Octopus-SI-OS/blob/main/docs/scenarios.md) de Octopus SI OS, y `deepseek-harness/AGENTS.md`, `docs/architecture.md` y los README de presets, plugin-manager, cordis-host-runner, repeat-tool-reminder y auto-review.

## 1. Qué es "self-evolving" y "self-improving" en un harness

Un **harness** es todo lo no paramétrico que rodea al modelo: prompts, herramientas, memoria/contexto, guards, políticas de permisos, verificación, orquestación y recuperación de fallos. El modelo no cambia; cambia el andamiaje.

Octopus separa dos conceptos y conviene adoptar la misma distinción:

- **Self-evolution (autoevolución):** el sistema modifica, bajo política, las condiciones de su trabajo futuro —objetivos, disparadores, herramientas, workers, contexto, entornos— y esos cambios persisten entre tareas. Es un *mecanismo*.
- **Self-improvement (automejora):** que esos cambios hagan al sistema medible y verificablemente mejor. Es un *resultado empírico*. Self-Harness es un método concreto para conseguirlo: minar fallos, proponer ediciones mínimas, aceptar solo lo que pasa una regresión.

Autoevolución sin compuerta de validación es deriva: el sistema cambia, pero nadie sabe si mejora. La automejora exige autoevolución más evaluador fijo.

### Taxonomía y dónde cae Alaira

| Eje | Opciones | Alaira (objetivo) |
|---|---|---|
| Qué evoluciona | pesos · contexto/memoria · skills/herramientas · harness declarado · código/arquitectura | harness declarado primero; skills, guards y código después |
| Quién propone | humano · meta-agente externo más fuerte (Meta-Harness) · el mismo modelo (Self-Harness) | cualquiera de los tres, configurable por ronda: el mismo modelo, otro modelo vía proveedor (OpenRouter, DeepSeek, otros) o un agente externo (Codex CLI, Cursor CLI, OpenCode); cada modo se etiqueta en el ledger |
| Qué modelo se mejora | local · remoto | cualquier modelo que Alaira ejecute, local o remoto; el linaje es por identidad de modelo |
| Cuándo | dentro de la tarea (Reflexion) · entre sesiones · offline por rondas | entre sesiones, por rondas explícitas o en inactividad |
| Cómo se acepta | sin compuerta · autoevaluación del modelo · verificador externo + regresión | verificador externo + regresión con conjuntos separados |
| Alcance | global · por modelo/variante | por modelo + cuantización + motor + versión + contexto |

Clasificación resultante: **automejora no paramétrica a nivel de harness, entre sesiones, con proponente intercambiable (el mismo modelo o un optimizador externo), compuerta de verificación determinista y linaje por modelo.** Con el mismo modelo es Self-Harness; con un agente más fuerte es Meta-Harness. Alaira soporta ambos sobre la misma infraestructura, y la capa de autoevolución de Octopus llega como fase posterior.

### Niveles de madurez

| Nivel | Capacidad | Prueba de que se alcanzó |
|---|---|---|
| L0 | Harness fijo, editado a mano | Estado actual |
| L1 | Observable: trazas, resultado verificado por tarea e identidad experimental | Cada ejecución de la batería tiene resultado y huella reproducible |
| L2 | Adaptable con humano en el bucle: candidatos generados, evaluados y promovidos tras confirmación | Un ciclo con un candidato aceptado y otro rechazado, con rollback |
| L3 | Automejora acotada: el ciclo corre sin humano sobre superficies declaradas | Varias rondas sin regresión en el conjunto de auditoría reservado |
| L4 | Autoevolución: el sistema crea skills, guards, herramientas, disparadores o workers, cada uno como candidato verificado | Una capacidad nueva escrita por el agente, verificada y reutilizada en tareas posteriores |

El plan apunta a L2 como primer hito serio y a L3 como meta; L4 queda como fase de investigación, igual que en Octopus, cuyo propio README reconoce que los modelos actuales no toman iniciativa por sí solos.

## 2. Qué tomar de cada fuente

**Del paper (Self-Harness):**

1. El harness como objeto versionado: un linaje h0, h1, … donde cada transición es una edición acotada con registro de auditoría (fallo objetivo, superficie editada, efecto esperado, riesgos).
2. Superficies editables declaradas: el proponente solo puede tocar puntos de configuración explícitos, no el bucle entero.
3. Minado de debilidades por firma `(causa del verificador, estado causal, mecanismo del agente)` con agrupación determinista, no similitud semántica difusa.
4. Propuestas paralelas diversas entre sí y mínimas cada una.
5. Regla de aceptación no regresiva: Δin ≥ 0, Δho ≥ 0 y al menos uno > 0, con repeticiones cuando la evaluación es estocástica.
6. Las mejoras encontradas son mecánicas y específicas del modelo: crear el artefacto pronto, cortar bucles de herramientas, no repetir comandos fallidos, middleware activado por error, persistir el entorno de shell. Son exactamente el tipo de cosas que un guard o un plugin de Cordis expresa bien.

**De Octopus (principios de SO):**

1. Núcleo pequeño, todo lo demás como descriptores: añadir capacidad declarando, no ramificando código. Eso hace que el sistema pueda inspeccionarse, reproducirse y modificarse a sí mismo.
2. Política formada, nunca almacenada: `grant = techo del worker ∩ cadena de entornos ∩ bindings`. Los entornos anidados solo pueden estrechar.
3. Ledger append-only como fuente de verdad; índices desechables.
4. Ejecuciones como datos, no procesos: se aparcan y despiertan; sobreviven reinicios.
5. Marks: prueba de que algo ocurrió, registrada solo tras pasar un verificador. Ni el modelo ni una interfaz pueden emitir un mark.
6. Automodificación en dos niveles: de descriptores (editar JSON/config) y de código (en worktree aislado, con verificación).

**Qué no tomar:** el kernel Rust ni su modelo de artefactos completo. Octopus es macOS, un único proveedor probado y una vista previa de investigación. Alaira ya tiene un microkernel funcional (Cordis); portar Octopus sería reescribir el producto. Se adoptan los principios y se implementan sobre los seams existentes.

## 3. Principios de SO aplicados a Alaira

La mayor parte del sustrato ya existe. La tabla distingue lo que se reutiliza de lo que falta.

| Principio de SO | Octopus | Equivalente actual en Alaira | Falta |
|---|---|---|---|
| Microkernel + módulos cargables | Kernel Rust + interfaces en carpetas | Cordis: todo es plugin, incluido el agent-loop; HMR recarga | — |
| Todo es un descriptor | `registry/` de JSON | Perfiles, bundles y `cordis.patch.yml` ordenados; `dsh --dump-config` | Manifiesto de superficies editables |
| Imagen del sistema versionada | Descriptores con hash en blobs | Presets con revisiones retenidas; agentes existentes conservan su revisión | Hash de contenido por revisión y persistencia de revisiones antiguas tras reinicio |
| Gestor de paquetes | Paquetes de interfaz | Plugin Manager instala/quita bundles | Instalación transaccional de un candidato y rollback |
| Arranque A/B y rollback | Revisión anterior seleccionable | Overlays `--patch` por capa | Puntero durable "revisión activa" + "última buena" |
| Anillos de privilegio | Evaluador fuera de alcance del worker | Sandbox, permission-presets, `fs-sandbox` | Anillo 0 inmutable para evaluador, gate, permisos y credenciales |
| Capacidades / política formada | `ceiling ∩ EE ∩ bindings` | Política de permisos por sesión (actualmente `danger-full-access`) | Política estrecha y formada para las ejecuciones de evaluación |
| Journal / log append-only | `ledger/movements.jsonl` | Session log JSONL con migraciones; session-query-sqlite como índice | Ledger de experimentos y decisiones |
| Procesos como datos | Runs que aparcan y despiertan | Sesiones persistentes, goals, jobs, schedule | Rondas de evolución como ejecuciones reanudables |
| Verificación antes de commit | Verifier + mark | Tests/CI del repo; auto-review (experimental, basado en modelo) | Paquetes verificadores deterministas por tarea y marks |
| Planificador y cuotas (cgroups) | Interfaces se ejecutan solas | Cola común de motores, timeout-policy, un residente en GPU | Presupuestos de tokens/tiempo/llamadas por candidato; programación en inactividad |
| Memoria virtual / paginación | Contexto por bindings | Compaction, spill, tool-result-pruner | Superficie editable de selección de contexto con límites |
| Syscalls tipadas | Artefacto in / artefacto out | Eventos `agent/*`, `tools/*`, waterfalls | — |
| Observabilidad (`/proc`, ptrace) | Topology, Movements | Inspector, session-inspector, panel de memoria/rendimiento | Vista de linaje del harness |

La conclusión de diseño: en Alaira **un harness es una composición Cordis** (perfil + bundles + patches + revisión de preset) y **una edición Δ es un overlay `cordis.patch.yml`** dirigido a filas por id. Eso da gratis lo que el paper obtuvo con un archivo Python de configuración: diffs legibles, hash de contenido, aplicación por capas y reversión retirando la capa.

## 4. Arquitectura objetivo

```mermaid
flowchart TB
    subgraph R0["Anillo 0 — inmutable para el ciclo"]
        EV["Evaluador + verificadores<br/>(paquetes deterministas)"]
        GATE["Compuerta de promoción<br/>(regla versionada)"]
        POL["Permisos, credenciales,<br/>Remote Control"]
        LED["Ledger de experimentos<br/>(append-only)"]
    end
    subgraph R1["Anillo 1 — infraestructura del ciclo"]
        RUN["Ejecutor de batería<br/>(perfil headless-eval + overlay)"]
        MIN["Minador de debilidades<br/>(firmas c, q, m)"]
        GEN["Genoma del harness<br/>(superficies editables + hash)"]
        PROMO["Promoción / rollback<br/>(revisión activa y última buena)"]
    end
    subgraph R3["Anillo 3 — escribible por el proponente"]
        PROP["Proponente intercambiable<br/>(mismo modelo · OpenRouter ·<br/>Codex CLI · Cursor CLI · OpenCode)"]
        CAND["Candidatos Δ<br/>(overlays YAML, skills, guards)"]
    end
    SES["Sesiones reales<br/>(session log + feedback)"] --> MIN
    RUN --> EV --> LED
    LED --> MIN --> PROP
    GEN --> PROP --> CAND --> RUN
    LED --> GATE --> PROMO --> GEN
    PROMO --> SES
```

### Componentes

**Genoma del harness.** Un manifiesto propiedad de Alaira que enumera las superficies que el ciclo puede editar: ids de fila Cordis y campos de config permitidos (por ejemplo `repeat-tool-reminder.config.thresholds`, secciones de prompt del preset experimental, skills locales, `timeout-policy`, límites de compaction). Cualquier candidato que toque algo fuera del manifiesto se rechaza antes de evaluarse. El genoma de una revisión es el hash de la composición normalizada que devuelve `--dump-config`.

**Identidad experimental.** Hash del GGUF o revisión del proveedor, cuantización, motor y versión (llama.cpp b11870, QVAC, Ollama), contexto, límite de salida, parámetros de generación, revisión del genoma, versión del evaluador y GPU. Una mejora vale solo para esa identidad. Esto depende del contrato de motores descrito en [idea.md](../idea.md): sin una identidad de motor estable, el linaje por modelo no es fiable. La fase 1 puede arrancar con un único modelo en llama.cpp mientras esa refactorización avanza.

**Ejecutor de batería.** Hoy los modelos locales solo se montan en el bundle `web-app`. Hace falta un perfil `headless-eval` (o un patch sobre `headless`) que monte `local-models`, una política de permisos estrecha y un workspace desechable por tarea (worktree o copia limpia). El candidato se aplica como `--patch` adicional. Esto reutiliza la vía de `BENCHMARK.md`: workspaces y session IDs separados por tarea.

**Verificadores y marks.** Paquetes con descriptor y script que leen el estado final del workspace y devuelven veredicto. El modelo nunca emite el resultado. Siguen el patrón de Octopus: borrar un verificador rompe solo las tareas que lo usan.

**Ledger de experimentos.** JSONL append-only en el home de Alaira, con índice SQLite desechable. Registra rondas, evidencias, candidatos, resultados por tarea y repetición, decisiones y activaciones. Estados: propuesto → preparado → evaluando → rechazado | validado → activado → revertido; una interrupción deja el estado incompleto con causa.

**Minador de debilidades.** Lee los session logs de la batería (y, con consentimiento, sesiones reales y `message-feedback`) mediante session-query. Asigna a cada fallo la firma `(causa del verificador, estado causal, mecanismo)` y agrupa por coincidencia exacta. Produce el paquete de evidencia: tamaño del grupo, casos representativos, síntomas y comportamientos exitosos que conservar.

**Proponente.** Recibe contexto acotado: genoma, paquete de evidencia, intentos previos y su resultado. Genera K candidatos distintos, cada uno con su registro de auditoría. El texto de trazas se trata como datos, nunca como instrucciones. Quién propone es configurable; la sección 4.1 detalla los backends.

### 4.1 Proveedores y agentes externos

Alaira no queda restringida a inferencia local. El ciclo separa tres roles y cada uno elige su backend de forma independiente:

| Rol | Qué hace | Backends posibles |
|---|---|---|
| Ejecutor (modelo objetivo) | Corre las tareas de la batería bajo el harness candidato; es el modelo que se mejora | llama.cpp, QVAC u Ollama locales; DeepSeek API; cualquier ruta de OpenRouter o gateway compatible con OpenAI vía `llm-pi-ai` |
| Proponente | Lee la evidencia y escribe candidatos | El mismo ejecutor (Self-Harness); otro modelo por `llm-pi-ai` (Meta-Harness por API); un agente de código externo |
| Evaluador | Juzga el estado final | Siempre verificadores deterministas del anillo 0, nunca un modelo |

El proponente puede ser un agente externo y para eso se reutilizan seams existentes:

| Agente | Vía de integración | Estado en el repo |
|---|---|---|
| OpenRouter (cualquier modelo) | `dsh-llm-pi-ai`, ruta con `apiKeyEnv` o sign-in | Existe; catálogo de OpenRouter incluido |
| Codex CLI | `dsh-subagent-codex` (delegación de una sola pasada) | Existe |
| OpenCode | `dsh-subagent-acp`, apuntando al servidor ACP de OpenCode | Seam existe; comando y versión a verificar en la instalación |
| Cursor CLI | `dsh-subagent-acp` si la versión instalada expone ACP; si no, un provider de una sola pasada con el mismo patrón que `subagent-codex` | Seam existe; adaptador por confirmar |
| Claude Code | `dsh-subagent-claude-code` | Existe |

Contrato del proponente: entrada = paquete de evidencia + genoma + manifiesto de superficies, entregados como archivos en un worktree de candidato; salida = overlay YAML, skill o diff de código dentro de ese worktree, más el registro de auditoría. Nada más cruza. El ciclo lee la salida del worktree, la valida contra el manifiesto y la pasa al ejecutor de la batería. El agente externo nunca promueve, nunca ejecuta el evaluador y nunca ve la batería reservada.

Esto también hace natural el nivel de código (F7): Codex, Cursor u OpenCode son buenos escribiendo plugins de Cordis en una rama, y el ciclo solo acepta lo que pasa build, pruebas del paquete y la batería.

Reglas al usar proveedores remotos:

- **Confinamiento:** un CLI externo trae sus propios permisos de herramientas. Se lanza con el worktree del candidato como directorio de trabajo, bajo el sandbox de Alaira y sin rutas de escritura hacia el anillo 0. Si el CLI no admite confinamiento suficiente, solo se usa en modo de propuesta textual (devuelve un diff que Alaira aplica).
- **Privacidad:** enviar trazas a un proveedor remoto es enviarle ese contenido. Requiere consentimiento por proveedor, minimización y redacción de secretos y rutas personales. La telemetría y la subida de sesiones de Alaira siguen desactivadas.
- **Coste:** presupuesto de tokens o de dinero por ronda y por proveedor, fijado antes de empezar; al agotarse, la ronda se detiene con estado incompleto.
- **Atribución:** el ledger registra proveedor, modelo, versión del CLI y modo (self, por API, agente externo). Una mejora encontrada por Codex para Nemotron es una mejora del harness de Nemotron, no de Codex.
- **Credenciales:** cada CLI usa su propia sesión o clave; Alaira no las copia al candidato ni las expone al ejecutor.

**Totalmente local cuando el hardware alcanza.** Nada del diseño exige la nube. Quien tenga una GPU capaz de correr un modelo fuerte como proponente (o un agente de código local servido por llama.cpp u Ollama) puede usar el mismo ciclo sin enviar nada fuera de su máquina. El modo de cómputo es configuración, no código: local completo, mixto (ejecutor local + proponente remoto) o remoto completo.

**Compuerta.** Implementa la regla del paper más las restricciones de la propuesta existente: tres conjuntos (desarrollo, validación, auditoría reservada), umbrales fijados antes de evaluar, repeticiones y presupuesto. Pasar la compuerta prueba mejora en la batería, no superioridad universal.

**Promoción y rollback.** Activar significa escribir de forma durable el puntero a una revisión del genoma antes de confirmar; solo las sesiones nuevas la usan (los presets ya garantizan que las sesiones existentes conservan su composición). Se conserva "última buena" para revertir con una acción.

### Política de anillos

El aislamiento se impone en el ejecutor, no con una frase en el prompt. El proponente y las ejecuciones de evaluación no pueden escribir el evaluador, los verificadores, la regla de la compuerta, el ledger, la batería reservada, los permisos ni las credenciales. El acceso completo que el usuario autorizó para conversaciones normales no cambia; las ejecuciones de evaluación usan una política propia y estrecha, porque sin ella los resultados no son atribuibles al harness.

## 5. Plan de acción

Cada fase termina con una evidencia en `planificacion/evidencias/` y su registro en `TASK-PLAN.md`, siguiendo los roles de `RELEVO-AGENTES.md`. Las fases son secuenciales salvo donde se indica.

### F0 — Decisiones y línea base

- ADR que fije: modelo objetivo inicial (propuesta: Nemotron 3.5 Bolt E4B Q4_K_M en llama.cpp, el único con evidencia real de Load/respuesta/Unload), proponente inicial (propuesta: un agente externo fuerte, por ejemplo Codex CLI u OpenRouter, porque un modelo E4B difícilmente propone bien sobre sí mismo; el modo self queda para comparar), primera superficie editable, criterio de aceptación con sus umbrales, presupuesto por ronda y consentimiento de envío de trazas por proveedor.
- Elegir la primera superficie a partir de fallos observados, no por intuición. Candidatas naturales según el paper: guía de verificación antes de concluir, umbrales de `repeat-tool-reminder`, recordatorio de artefacto requerido tras error de herramienta.
- Salida: ADR aprobado, sin código.

### F1 — Observabilidad (L1)

- Ledger de experimentos (esquema, escritura atómica con `dsh-atomic-write`, índice SQLite).
- Calculador de identidad experimental y hash del genoma a partir de `--dump-config`.
- Exportador de trazas por tarea vía session-query, minimizadas.
- Salida: una ejecución manual de una tarea queda registrada con identidad, traza y resultado reproducible.

### F2 — Evaluador, verificadores y batería

- Perfil `headless-eval` con `local-models` y `llm-pi-ai`, permisos estrechos y workspace desechable por tarea, de modo que el modelo objetivo pueda ser local o remoto.
- Batería inicial pequeña y representativa del uso de Alaira: 12 tareas de desarrollo, 8 de validación y 6 de auditoría reservada. Tipos: edición acotada de repositorio, creación de artefacto, archivos estructurados, recuperación de error de herramienta, finalización comprobada, y controles negativos (tareas donde no debe crearse nada, o donde un archivo vacío no basta).
- Un verificador determinista por tarea.
- Aislamiento del anillo 0 aplicado por el sandbox del ejecutor.
- Salida: línea base h0 medida con dos repeticiones por tarea, resultados por tarea en el ledger.

Coste estimado: una ronda con línea base en caché y K = 2 candidatos sobre desarrollo + validación con dos repeticiones son unas 80 ejecuciones. En la RTX 2050 de 4 GB, con un solo modelo residente y tareas de 2 a 5 minutos, eso son del orden de 3 a 7 horas; con un ejecutor remoto las ejecuciones pueden paralelizarse y el límite pasa a ser el presupuesto de tokens. Es una estimación a confirmar en F2.

### F3 — Genoma, candidatos y promoción

- Manifiesto de superficies editables y validador que rechaza candidatos fuera de él.
- Candidatos como overlays `cordis.patch.yml` con hash; aplicación vía `--patch` en el ejecutor.
- Puntero durable de revisión activa y última buena; activación solo para sesiones nuevas; rollback.
- Salida: un candidato escrito a mano se evalúa, se activa, sobrevive a un reinicio y se revierte.

### F4 — Minador y proponente

- Firmas de fallo y agrupación determinista; ordenación por soporte y accionabilidad.
- Contrato del proponente (worktree de entrada/salida) y backends: mismo modelo, ruta `llm-pi-ai` (OpenRouter), `subagent-codex`, `subagent-acp` para OpenCode y Cursor CLI (o adaptador de una sola pasada si Cursor no expone ACP).
- Confinamiento del agente externo al worktree del candidato; presupuesto y consentimiento por proveedor.
- K candidatos diversos, registro de auditoría por candidato; ejecución disparada manualmente desde la UI o CLI.
- Salida: con al menos dos proponentes distintos (por ejemplo self y Codex), candidatos ligados a grupos de fallos reales, comparables en el ledger.

### F5 — Primer ciclo completo (L2)

- Compuerta con la regla fijada en F0; promoción tras confirmación humana.
- Salida obligatoria, igual que en la propuesta existente: un candidato aceptado, uno rechazado, recuperación tras caída a mitad de ronda y reversión. Medición final en el conjunto de auditoría reservado.

### F6 — Panel de evolución (en paralelo con F4–F5)

- En Settings, una vista de linaje: revisiones, diffs de cada candidato, resultados por tarea, decisión, botón de activar/revertir. Mismos datos accesibles desde Remote Control.
- Copy por diccionarios de locale; paleta ALAIRA sobre la UX de Harness.

### F7 — Superficies más ricas

Ampliar una superficie por vez, cada una con su línea base:

1. Skills locales generadas por el modelo (equivalente a "dependency-verifier skill" del paper).
2. Guards y middleware nuevos como plugins pequeños: corte de bucles por número total de llamadas, redirección tras error de herramienta, comprobación de artefacto antes de cerrar turno vía `agent/turn-stopping`.
3. Selección de contexto y compaction, con límites de tamaño.
4. Candidatos de código: rama en worktree, `build:artifacts` + `build:check` + pruebas del paquete antes de entrar a evaluación; instalación como bundle por Plugin Manager.

### F8 — Automejora continua y autoevolución (L3 → L4)

- Rondas programadas en inactividad mediante `schedule`/`jobs`, respetando que solo un modelo ocupe la GPU y que el usuario tiene prioridad.
- Promoción automática solo para superficies de bajo riesgo y con márgenes medidos; el resto sigue pidiendo confirmación.
- Linajes por modelo y prueba explícita de transferencia antes de reutilizar una mejora en otra variante.
- Autoevolución al estilo Octopus: el agente puede proponer nuevos disparadores, goals o herramientas, pero cada cambio entra como candidato del genoma y pasa la misma compuerta.

## 6. Métricas y criterios de éxito

- Primarias: tasa de paso por conjunto (desarrollo, validación, auditoría), por tarea y repetición.
- Secundarias: tokens, tiempo, llamadas a herramientas, llamadas repetidas, errores de herramienta, efectos incorrectos en controles negativos.
- Estabilidad: varianza entre repeticiones; con muestras pequeñas, intervalos por bootstrap y comparación pareada por tarea antes de cualquier promoción automática.
- Éxito de L2: el ciclo completo de F5 con evidencia. Éxito de L3: dos o más rondas promovidas sin regresión en auditoría reservada.

## 7. Riesgos

| Riesgo | Mitigación |
|---|---|
| Reward hacking (editar tests, vaciar verificaciones, leer respuestas) | Anillo 0 aplicado por sandbox; verificadores fuera del manifiesto; controles negativos |
| Sobreajuste a la batería | Conjunto de auditoría reservado que nunca alimenta propuestas; renovación periódica de tareas |
| Ruido con muestras pequeñas | Repeticiones, comparación pareada, umbrales fijados de antemano |
| Recursos limitados (4 GB VRAM) | Batería pequeña, línea base en caché, rondas en inactividad, un residente |
| Inyección desde trazas, PDFs o repos | Trazas como datos; contexto del proponente minimizado; el proponente no tiene herramientas de escritura fuera de candidatos |
| Cambio de motor o versión invalida resultados | Identidad experimental en cada registro; nueva línea base al cambiar |
| Cambios del prompt rompen caché KV | Medir latencia como métrica secundaria; activar solo en sesiones nuevas |
| Privacidad | Telemetría y subida de sesiones siguen desactivadas; sesiones reales solo entran al minador con consentimiento explícito; envío a proveedores remotos con consentimiento por proveedor, minimización y redacción |
| Agente externo con permisos propios (Codex, Cursor, OpenCode) | Worktree de candidato como único directorio escribible bajo sandbox de Alaira; si no es confinable, solo modo de diff textual |
| Coste y cuotas de proveedores | Presupuesto por ronda y proveedor fijado antes de empezar; parada con estado incompleto al agotarse |
| Cambios de versión de CLIs o modelos remotos | Versión del CLI y revisión del modelo en el ledger; un proveedor que cambia sin aviso invalida comparaciones y obliga a nueva línea base |

## 8. Relación con el trabajo en curso

- La inversión de dependencias de motores de [idea.md](../idea.md) es la base de la identidad experimental por motor; no bloquea F0–F2 con un único modelo en llama.cpp, pero sí F8.
- La propuesta [mejora continua del harness por modelo](arquitectura-self-improving-alaira-2026-11-02.md) sigue siendo la referencia metodológica; este plan no la reemplaza.
- Registrar este plan como paquete de trabajo nuevo en `TASK-PLAN.md` queda pendiente de decisión del usuario.
