# Alaira Harness: explicación del proyecto

Fecha: 2026-11-16. Para: el dueño del proyecto.
Cómo está escrito: separa **lo demostrado** (hay un commit, un archivo o una prueba que se puede revisar) de **lo planeado** (todavía no existe o no se ha medido). Los términos técnicos se explican la primera vez que aparecen y hay un glosario al final.

---

## 1. Qué es Alaira en una página

**Alaira Harness** es una copia modificada (un *fork*) de **DeepSeek Harness** (abreviado DSH, licencia MIT, que exige conservar su atribución). DSH es una aplicación que pone a un modelo de lenguaje a trabajar como agente: lee y edita archivos, ejecuta herramientas y conversa. Está en `deepseek-harness/`.

Alaira añade dos cosas:

1. **Inferencia local en Windows.** Los modelos corren en tu equipo (llama.cpp, QVAC, Ollama, LM Studio), sin cuenta ni clave API. En tu máquina llama.cpp y Ollama usan la GPU NVIDIA RTX 2050 de 4 GB, no la gráfica integrada. La telemetría y el envío de sesiones están apagados.
2. **Un ciclo de automejora del harness.** Aquí "harness" es todo lo que rodea al modelo: prompts, *skills* (instrucciones reutilizables), herramientas, *guards* (reglas que bloquean acciones), verificadores. El ciclo intenta mejorar eso **con el modelo fijo**. A esto el proyecto lo llama "RSI" (automejora recursiva), pero entendido de forma acotada: **no se entrenan pesos**. El ciclo es:

   propuesta de cambio → evaluación aislada → aceptar o rechazar → desplegar o revertir.

**Estado honesto:** el ciclo existe como código y pasa pruebas con tareas y fixtures. **No existe todavía ninguna mejora demostrada con un modelo real.** Las tres campañas nativas del 2026-11-13 terminaron en rechazo correcto (el ciclo descartó candidatos que no mejoraban). Eso valida que la compuerta no deja pasar basura; no valida que el ciclo sepa producir algo mejor. Además, no hay ahora un GGUF completo para probarlo (ver sección 6).

---

## 2. Cómo está hecho DSH y por qué el fork sale caro

**Cordis** es el framework base de DSH. Todo en DSH es un *plugin* de Cordis: el adaptador de modelos, el registro de herramientas, el log de sesión y hasta el bucle del agente. Los plugins se comunican por *servicios* (`ctx.llm`, `ctx.tools`, `ctx.agents`...) y *eventos* (`tools/pre-execute`, `agent/pre-step`...). Un **perfil** (`web`, `headless`, `sdk`, `acp`) es una composición de **bundles** (paquetes de configuración y plugins) que se apilan y se pueden parchear con archivos `cordis.patch.yml`. Fuente: `deepseek-harness/docs/architecture.md`.

```mermaid
flowchart TB
  subgraph Perfil["Perfil dsh (por ejemplo web o sdk)"]
    B1["bundle base: modelos, herramientas,<br/>sesión, sandbox, telemetría"]
    B2["bundle web-app / sdk-app / headless"]
    P["cordis.patch.yml del usuario"]
  end
  B1 --> B2 --> P
  subgraph Paquetes["Paquetes internos de DSH (plugins Cordis)"]
    S["core/session: log de eventos"]
    T["core/tools: herramientas y guards"]
    A["core/agent-loop: bucle del agente"]
    L["llm/llm: adaptadores de modelo"]
    API["api/session-controller"]
    UI["client/*: interfaz web"]
  end
  Perfil --> Paquetes
```

**Por qué el fork es costoso.** `deepseek-harness/UPSTREAM.md` dice que las APIs internas de DSH son pre-estables: pueden cambiar entre versiones aunque Git fusione sin conflictos. Lo que se vio en esta sesión lo confirma:

- Upstream tenía unos 1.370 commits que Alaira no tenía. El merge con `0.2.2-rc.3` tenía 63 archivos en conflicto (según ADR-D3).
- Alaira había tocado 364 archivos fuera de `packages/alaira`, incluidos internos como `llm/llm/src/types.ts` y `core/tools/src/index.ts`. Cada actualización de DSH obliga a revisar y reconciliar esos cambios.
- Tras el merge hubo que adaptar el código a APIs nuevas de upstream (ver sección 5).

---

## 3. La decisión híbrida (ADR-D3)

Se compararon tres caminos (detalle en `planificacion/decisiones/ADR-D3.md`):

| Opción | Idea | Por qué no sola |
|---|---|---|
| Plugins sobre DSH | Todo el ciclo como plugins Cordis | Depende de APIs internas inestables; el evaluador compartiría proceso con lo que se optimiza; la UI se acopla a componentes internos |
| Infraestructura propia | Ciclo independiente, DSH solo por debajo | Los drivers locales, los guards sobre `tools/*` y las tarjetas de UI solo existen como plugin dentro de DSH |
| **Híbrida (adoptada)** | Lo que decide vive fuera; lo que toca DSH es un conector delgado | Es el compromiso |

**Tres anillos:**

1. **Núcleo Alaira** (`alaira-core/`, TypeScript, sin imports de DSH ni de npm): minero de fallos, contrato del proponente, admisión por manifiesto, evaluador aislado, regla de aceptación R1–R5, partición sellada, ledger, almacén de perfiles, promoción y rollback.
2. **Conector DSH**: un bundle que usa solo puntos de extensión documentados (`ctx.llm`, eventos `tools/*` y `agent/*`, presets, tarjetas de ajustes) más un ejecutor que corre las tareas con `dsh --profile sdk` por JSON-RPC (un protocolo de mensajes JSON entre procesos), pasando el perfil candidato como patch.
3. **Delta del fork en cero** en `packages/core`, `packages/llm/llm` y `packages/api`. La marca va por slots, locales y patches.

Hermit (Infini-AI-Lab, Python, Apache-2.0) solo se toma como **concepto** (adaptador externo versionado, manifiesto `learnable/fixed` leído desde una raíz inmutable, interfaz Trainer/Evolver, comparación `none/root/final`) y, opcionalmente, como proponente dentro de un contenedor. Alaira debe funcionar en Windows sin Python.

```mermaid
flowchart LR
  subgraph Antes["Antes: ciclo dentro del fork"]
    direction TB
    A1["packages/alaira/*<br/>(~8 paquetes con la lógica del ciclo)"]
    A2["Cordis + @deepseek-ai/dsh-*"]
    A3["Ediciones en core, llm, api"]
    A1 --> A2
    A3 --> A2
  end
  subgraph Despues["Después: híbrida (objetivo)"]
    direction TB
    N["Anillo 1: alaira-core<br/>repo git propio, solo node:*"]
    C["Anillo 2: conector DSH<br/>plugins Cordis + ejecutor 'dsh --profile sdk'"]
    D["Anillo 3: DSH sin ediciones<br/>en core, llm/llm, api"]
    C -->|"puertos (ports.ts)"| N
    C -->|"puntos de extensión documentados"| D
  end
  Antes -.->|"H0 y H1"| Despues
```

**Estado real de esta migración (verificado leyendo archivos):**

- Demostrado: `alaira-core/` existe como repositorio git independiente con 5 commits (el último, `237a1ab`, del 2026-11-16) y un README que declara cero dependencias. Los puertos que la app anfitriona implementa están en `alaira-core/src/tasks/ports.ts`. En el árbol de trabajo de DSH, los paquetes `packages/alaira/*` ya son reexportaciones de una línea, por ejemplo `gate/src/gate.ts` contiene `export * from '@alaira/core/src/gate/gate.ts'`.
- **Aún no cumplido:** el "delta cero" del anillo 3. Hoy, contra el upstream `39163dd30f`, `git diff --stat` en `packages/core`, `packages/llm/llm` y `packages/api` muestra **21 archivos con 224 inserciones y 18 borrados** (entre ellos `llm/llm/src/types.ts`, `core/tools/src/pipeline.ts`, `core/agent-loop/src/index.ts`, `api/session-controller/src/index.ts`). Es la meta de H2, no un hecho. Quitar o mover esas ediciones al conector es trabajo pendiente.

---

## 4. El ciclo de automejora paso a paso

Definido en `planificacion/GOAL-RSI-HIBRIDO-2026-11-15.md`.

```mermaid
flowchart TD
  S0["Perfil activo (puntero atómico)"] --> E1["1. Evidencia:<br/>evaluar en held-in y held-out"]
  E1 --> M["Minero de fallos:<br/>síntoma, checks fallidos, fragmentos de traza<br/>(solo de held-in)"]
  M --> P["2. Proponente (modelo o Hermit en contenedor):<br/>K candidatos con efecto esperado"]
  P --> ADM{"Admisión por manifiesto:<br/>¿toca solo superficies editables?"}
  ADM -- "no" --> REJ0["Rechazo registrado"]
  ADM -- "sí" --> EV["3. Evaluación aislada en contenedor:<br/>mismo digest base, mismas tareas,<br/>repeticiones, semillas y tope de tokens"]
  EV --> G{"4. Compuerta R1-R5:<br/>no empeora held-in ni held-out,<br/>mejora al menos uno, 0 violaciones duras,<br/>costo bajo el techo, ejecuciones completas"}
  G -- "no" --> REJ["Rechazo con motivo en el ledger"]
  G -- "sí" --> DEP["5. Despliegue: revisión nueva,<br/>cambio atómico del puntero"]
  DEP --> S0
  DEP --> CK["Checkpoint sellado periódico"]
  CK -- "regresión" --> RB["6. Rollback: puntero a un digest anterior"]
  RB --> S0
  REJ --> LED[("Ledger de solo añadir")]
  REJ0 --> LED
  DEP --> LED
```

Glosario rápido del diagrama: **held-in** son tareas cuyos fallos el proponente puede ver; **held-out** son tareas que el proponente no ve pero la compuerta usa; **sellada** es una partición que no se consulta durante el ciclo, solo al final. **Ledger** es un registro de solo añadir (SQLite) de cada experimento. **Digest** es el hash SHA-256 que identifica una versión exacta.

### Qué el optimizador nunca puede tocar

Estas piezas se leen siempre desde una raíz que el candidato no puede escribir. Si el optimizador pudiera editarlas, podría "ganar" cambiando el examen.

- Tareas, verificadores y la pertenencia a las particiones.
- La regla de aceptación R1–R5, los umbrales, el techo de costo y el presupuesto sellado.
- El evaluador, el runner aislado y la imagen del contenedor.
- El manifiesto de superficies editables.
- El ledger, el journal, el puntero activo y el rollback.
- La política de herramientas, permisos y sandbox (un candidato solo puede **restringirlos**).
- La identidad del modelo, el muestreo y las semillas de evaluación.
- La telemetría, las credenciales y el interruptor de automejora (`alaira.selfImproving.enabled = false` por defecto).

### Lo que el optimizador sí puede editar

Prompts, skills y otras superficies listadas en el manifiesto de perfil, siempre que la admisión por manifiesto acepte el diff.

### El experimento que demostraría mejora (planeado, no ejecutado)

- Un GGUF fijo identificado por SHA-256, con mismo motor, contexto y temperatura.
- Al menos 80 tareas propias con IDs opacos: 30 held-in, 20 held-out, 30 selladas, con cadena canario en las selladas.
- Condiciones: **C0** (base sin ciclo), **C1** (ciclo completo) y **ablación** (mismo ciclo aceptando todo, sin compuerta). Mismo presupuesto de tokens, rondas y candidatos.
- 3 semillas del proponente por condición y 3 repeticiones del ejecutor por tarea.
- Medida primaria: éxito en la partición sellada del perfil final frente a C0, pareado por tarea, consultada una sola vez, con McNemar exacto y bootstrap pareado, prerregistrados. Hay mejora si el límite inferior del IC al 95 % es mayor que cero.
- Límite que el propio goal reconoce: con 30 tareas selladas solo se detectan efectos grandes; un resultado nulo no prueba equivalencia.
- Antes de eso, un **control positivo**: plantar un defecto conocido y comprobar que el ciclo lo corrige y lo promueve. Valida la tubería, no cuenta como resultado.

---

## 5. Qué se hizo en esta sesión (2026-11-15/16)

### H0: resguardar el trabajo (cerrado según el goal)

**Demostrado por commits:**

- `68bc52d39c`: merge con upstream `0.2.2-rc.3`, confirmado por ti.
- `7a472ee504` en la rama `alaira/rsi-h0` de `deepseek-harness`: "restore self-improving cycle sources on upstream 0.2.2-rc.3". Es el único commit entre el merge y la punta de esa rama. Hasta entonces las fuentes del ciclo solo existían en la parte untracked de un stash; hay respaldo en la rama `backup/stash-rsi-2026-11-15`.
- Arreglos descritos en el goal: adaptación a APIs nuevas de upstream (ejecución de tools por lotes, servicio `connection.authentication`, evento `webserver/authorize`, códigos de `LlmError`), reconstrucción de `tsconfig.base`/host/client, sección de prompt duplicada eliminada, vistas de artifacts opcionales, un mock tipado en un test de upstream, 76 avisos de lint, pins de integridad re-fijados tras revisar los cambios de upstream.
- `build:check` pasó en host y cliente, según lo registrado. **No lo volví a ejecutar** al escribir este documento (solo lectura).
- Cambio de comportamiento a tener presente: una llamada cancelada antes de despacharse ya no deja registro de auditoría, porque no se ejecuta nada.

### H1: extraer el núcleo (en curso, sin cerrar)

**Demostrado:**

- `alaira-core/` es un repositorio git propio con módulos `protocol`, `ledger`, `gate`, `userland`, `profile`, `tasks`, `proposer`, `loop`, `schema.ts` (validador propio en lugar de zod) y `util.ts`.
- `scripts/check-imports.mjs` falla si alguna fuente o prueba importa algo distinto de `node:*` o archivos relativos. Pruebas con `node:test` (se informó 150 pasan, 9 omitidas por Docker/git; yo no las ejecuté).
- Cinco commits: `4facb47` (extracción), `80041bf` (finales de línea LF y fixtures exactos), `a676fed` (catálogo, particiones, verificadores y ejecuciones aisladas), `d2c6b58` (evaluación de campaña y checkpoints sellados sobre puertos del anfitrión), `237a1ab` (contrato del proponente, minero y loop de campaña).
- Qué se queda en DSH: plugins Cordis (`host.ts`, `index.ts`), `host-start.ts`, `model-evaluation.ts`, el adaptador del proponente (`proposer.ts`, `model-json.ts`) y los pins de despliegue (`harness-profile/src/integrity.ts`).

**En curso, sin commit (se ve en `git status`):**

- En `deepseek-harness` hay 82 entradas modificadas o nuevas en el árbol de trabajo (80 archivos modificados, unas 220 inserciones y 9.713 borrados según `git diff --stat`): son los `packages/alaira/*` convertidos en reexportaciones, más `tsconfig.base.json` (alias) y `tsconfig.host.json`.
- En `alaira-core` hay 3 archivos modificados sin commit: `package.json` (export `./src/*`), `src/profile/index.ts` y `src/profile/integrity.ts` (se exporta `hashRegularFileSync`).
- Se informó que las suites de DSH pasan contra el núcleo (228). Falta: verificadores del repo, build completo y commit.

**Qué significa y qué no.** H1 demuestra una separación de código y que el núcleo compila y pasa sus pruebas sin DSH instalado. No demuestra que el ciclo mejore nada ni que el conector funcione con el SDK de DSH; eso es H2 y H3.

---

## 6. Qué falta, riesgos y dependencias externas

```mermaid
flowchart LR
  H0["H0 Resguardar<br/>CERRADO"]:::done --> H1["H1 Extraer núcleo<br/>EN CURSO"]:::wip
  H1 --> H2["H2 Conector por contrato<br/>PENDIENTE"]:::todo
  H2 --> H3["H3 Controles con modelo real<br/>PENDIENTE, bloqueado por GGUF"]:::blocked
  H3 --> H5["H5 Experimento C0/C1/ablación<br/>PENDIENTE"]:::todo
  H4["H4 Catálogo >=80 tareas y prerregistro<br/>PENDIENTE (paralelo)"]:::todo --> H5
  H2 -.-> H6["H6 Puente Hermit<br/>OPCIONAL"]:::opt
  classDef done fill:#bfe8c4,stroke:#2c7a3f,color:#000
  classDef wip fill:#ffe9a8,stroke:#a77b00,color:#000
  classDef todo fill:#e3e3e3,stroke:#777,color:#000
  classDef blocked fill:#f7c2c2,stroke:#a33,color:#000
  classDef opt fill:#e3e3e3,stroke:#999,stroke-dasharray: 4 3,color:#000
```

| Hito | Criterio de aceptación (del goal) | Depende de | Estado |
|---|---|---|---|
| H0 | Fuentes en commits, merge resuelto, `build:check` verde | Tu decisión sobre el merge | Cerrado |
| H1 | Núcleo sin imports de `@deepseek-ai/*`, pruebas sin DSH | H0 | En curso: falta build completo y commit |
| H2 | El ejecutor corre tareas vía `dsh --profile sdk`; suite de conformidad pasa en `0.2.1-rc.3` y `0.2.2-rc.3` sin tocar el núcleo; cero ediciones en `core`, `llm/llm`, `api` | H1; estabilidad del protocolo SDK | No iniciado. Hoy hay 21 archivos editados en esas rutas |
| H3 | Con modelo real: defecto plantado aceptado y promovido; candidato regresivo rechazado; caída durante la promoción restaura el digest anterior | H2; GGUF completo; GPU libre; imagen Docker fijada | Bloqueado por el modelo |
| H4 | Al menos 80 tareas con splits hasheados, partición sellada inaccesible al proponente, prerregistro con hash anterior a toda corrida | Redactar tareas | No iniciado. Existe un catálogo pequeño (`alaira-core/catalogs/confirmatory-alaira-owned/` y 6 tareas en `alaira-core/tasks/`) |
| H5 | C0, C1 y ablación con 3 semillas; reporte con vectores pareados, intervalos, costo e inflación | H3, H4; horas de GPU | No iniciado |
| H6 | Un Evolver de Hermit propone desde un contenedor y pasa por la misma compuerta | H2; Python 3.12, contenedor Linux, Hermit fijado | Opcional |

### Riesgos y dependencias externas

- **Modelo:** la raíz de modelos (`%LOCALAPPDATA%\Alaira\models`) contiene solo un archivo `.part` de unos 499 MB, fechado el 2026-10-25, es decir, una descarga incompleta, no un GGUF utilizable. H3 y H5 no pueden empezar sin un modelo completo.
- **GPU única de 4 GB:** un solo dueño debe servir el modelo al producto y a la evaluación; si dos procesos compiten, fallan o se contaminan los resultados.
- **El protocolo SDK también puede cambiar.** El plan reduce el riesgo, no lo elimina; por eso H2 exige una suite de conformidad en dos versiones de DSH.
- **El evaluador antiguo no usaba el bucle del agente de DSH** (ADR-D3). Una mejora medida ahí no sería automáticamente una mejora del producto. El ejecutor vía SDK de H2 corrige eso, pero todavía no existe.
- **Potencia estadística:** 30 tareas selladas solo detectan efectos grandes. Un resultado negativo es válido y se reportará como tal.
- **Contenedores:** la evaluación aislada necesita Docker y una imagen fijada; varias pruebas se omiten hoy por no tenerlo en el entorno de pruebas.
- **La UI de cliente** seguirá siendo la parte más frágil ante cambios de upstream.
- **Instalador:** el EXE existente (`dist/Alaira-Harness-0.2.1-rc.3-local.2-Setup.exe`) es de la versión anterior, no está firmado y no incluye nada de lo nuevo.
- **Sin destino remoto para Alaira:** no hay `origin` definido para publicar; el push al upstream está deshabilitado. No se ha hecho push.

---

## 7. Glosario breve

- **Harness:** el andamiaje alrededor del modelo (prompts, skills, herramientas, guards, verificadores).
- **DSH:** DeepSeek Harness, la aplicación base de la que Alaira es fork.
- **Fork / upstream:** copia modificada de un proyecto / el proyecto original.
- **Cordis:** framework de plugins sobre el que está hecho DSH.
- **Bundle / perfil:** paquete de configuración y plugins / composición de bundles que arranca `dsh --profile <nombre>`.
- **SDK (perfil `sdk`):** servidor JSON-RPC de DSH que permite manejar el agente desde otro programa.
- **GGUF:** formato de archivo de pesos de modelos para llama.cpp.
- **RSI:** aquí, automejora del harness con el modelo fijo; no es entrenar pesos.
- **Superficie editable:** parte del harness que el optimizador puede modificar según el manifiesto.
- **Held-in / held-out / sellada:** particiones de tareas visibles al proponente / ocultas pero usadas por la compuerta / reservadas para la medición final.
- **R1–R5:** las cinco reglas de la compuerta de aceptación.
- **Ledger:** registro de solo añadir de los experimentos.
- **Digest:** hash SHA-256 que identifica una versión exacta de un perfil.
- **Rollback:** volver el puntero activo a una versión anterior.
- **Control positivo:** prueba con un defecto plantado, para validar la tubería.
- **McNemar / bootstrap pareado:** pruebas estadísticas para comparar dos condiciones sobre las mismas tareas.
- **Ablación:** variante sin la compuerta, para medir cuánto aporta.
- **Hermit:** proyecto externo en Python del que se reutilizan conceptos; integración opcional.
- **ADR:** registro de decisión de arquitectura (`planificacion/decisiones/`).

## Fuentes

`LEEME.md`, `idea.md`, `planificacion/GOAL-RSI-HIBRIDO-2026-11-15.md`, `planificacion/GOAL-VIGENTE.md`, `planificacion/decisiones/ADR-D3.md`, `planificacion/REPORTE-ESTADO-VS-PAPER-2026-11-11.md`, `deepseek-harness/UPSTREAM.md`, `deepseek-harness/docs/architecture.md`, `alaira-core/README.md`, y `git log`, `git status`, `git diff --stat` de ambos repositorios, leídos el 2026-11-16.
