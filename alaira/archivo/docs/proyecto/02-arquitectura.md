# 02 — Arquitectura

Estructura según la plantilla [arc42](https://docs.arc42.org/home/) y diagramas según el [modelo C4](https://c4model.com/) (contexto, contenedores, componentes). Los objetivos de calidad y las restricciones están en [01](01-vision-y-alcance.md) §5–6; aquí no se repiten.

Las etiquetas **Demostrado / Implementado / Propuesto** siguen la convención del [índice](00-indice.md).

## 1. Estrategia de solución

| Decisión | Por qué | Estado |
|---|---|---|
| **Tres anillos**: núcleo propio, conector a DSH, fork sin cambios en sus internos | Aislar la lógica de automejora de un upstream que cambia rápido (ADR-D3) | Núcleo demostrado; conector en curso; delta del fork pendiente |
| **Puertos y adaptadores** (arquitectura hexagonal): el núcleo define interfaces y el exterior las implementa | El núcleo se prueba sin DSH, sin modelo y sin Docker; cambiar de host o de proponente no toca la lógica | Parcial: existen los puertos de evaluación y de proponente; faltan los de persistencia, reloj y telemetría |
| **Evaluar con el harness real**, en otro proceso | Lo que se mide debe ser lo que usa la persona; el evaluador no comparte memoria con el código candidato | Implementado con modelo simulado |
| **El perfil es un árbol de archivos versionado**; el candidato es un diff | Se puede inspeccionar, comparar por hash y revertir | Implementado |
| **Registro que solo admite añadir**, con cadena de hashes | La historia de decisiones no se puede reescribir sin que se note | Implementado |
| **Lo que decide no es editable**: tareas, regla, presupuestos y registros se leen desde una raíz que el candidato no puede escribir | Evitar que el optimizador gane cambiando el examen | Parcial: admisión por manifiesto implementada; confinamiento de proceso en curso |
| **Fallar cerrado**: ante un dato faltante (uso de tokens, identidad del modelo, ejecución incompleta) se rechaza | Un "no sé" nunca se convierte en una aceptación | Implementado en la compuerta y en el evaluador |

## 2. Contexto (C4 nivel 1)

```mermaid
flowchart TB
    persona["Persona que usa Alaira<br/>(lanza campañas, revisa resultados)"]
    subgraph sistema["Alaira"]
        alaira["Ciclo de automejora<br/>del harness"]
    end
    dsh["DeepSeek Harness<br/>(agente y herramientas)"]
    motor["Motor de modelo local<br/>(llama.cpp, Ollama, QVAC, LM Studio)"]
    docker["Docker Desktop<br/>(aislamiento)"]
    git["Git<br/>(versiones del perfil)"]
    prop["Proponente externo opcional<br/>(Hermit, grafo LangGraph)"]
    obs["Backend de observabilidad opcional<br/>(colector OTLP, LangSmith)"]

    persona -->|"configura y lanza"| alaira
    alaira -->|"ejecuta tareas a través de"| dsh
    dsh -->|"pide generación"| motor
    alaira -->|"confina evaluaciones en"| docker
    alaira -->|"versiona perfiles con"| git
    prop -.->|"propone candidatos"| alaira
    alaira -.->|"exporta trazas y métricas"| obs
```

Las líneas punteadas son opcionales y están apagadas por defecto. Ningún dato sale del equipo salvo que la persona active un exportador.

## 3. Contenedores (C4 nivel 2)

"Contenedor" aquí significa unidad que se ejecuta o almacena por separado, no contenedor Docker.

```mermaid
flowchart TB
    subgraph host["Equipo Windows"]
        cli["CLI / panel de Alaira<br/>(raíz de composición)<br/>Propuesto"]
        core["alaira-core<br/>(biblioteca TypeScript)<br/>Demostrado"]
        con["Conector DSH<br/>(bundle con plugins Cordis)<br/>Implementado"]
        modelo["Servidor de modelo<br/>(único dueño de la GPU)"]
        subgraph datos["Datos en disco (carpeta de Alaira)"]
            ledger[("Ledger de experimentos<br/>SQLite, solo añadir")]
            journal[("Journal de campaña<br/>SQLite")]
            evid[("Observaciones por tarea<br/>SQLite")]
            perfiles[("Almacén de perfiles<br/>archivos por digest + puntero activo")]
            sellado[("Presupuesto sellado<br/>SQLite")]
            eventos[("Eventos de campaña<br/>JSONL · Propuesto")]
        end
        subgraph caja["Contenedor Docker por evaluación · sin red, raíz de solo lectura"]
            rt["Runtime DSH<br/>dsh --profile sdk"]
            ws["Espacio de trabajo desechable"]
        end
    end

    cli --> core
    cli --> con
    core -->|"JSON-RPC por stdio"| rt
    rt --> ws
    rt -->|"vía única y limitada"| modelo
    con -->|"registra drivers y política"| modelo
    core --> ledger & journal & evid & perfiles & sellado & eventos
```

| Contenedor | Responsabilidad | Tecnología | Estado |
|---|---|---|---|
| `alaira-core` | Toda la lógica de automejora y sus puertos | TypeScript sobre Node 24, sin dependencias | Demostrado |
| Conector DSH | Lo que solo puede vivir dentro de DSH: drivers de modelos locales, política de herramientas, auditoría, tarjetas de UI | Plugins Cordis en `packages/alaira/*` y `packages/host/local-models` | Implementado |
| Runtime DSH | El agente real que resuelve cada tarea | DSH sin modificar, perfil `sdk`, un proceso por evaluación | Implementado con modelo simulado |
| Servidor de modelo | Servir el modelo fijo a producto y evaluación | llama.cpp gestionado por el conector | Demostrado para el producto; sin integrar con el contenedor de evaluación |
| CLI / panel | Componer todo, lanzar y observar campañas | Por definir (ver §9, P1) | Propuesto |
| Almacenes | Persistencia durable de decisiones, progreso, observaciones y perfiles | SQLite (`node:sqlite`) y archivos | Implementado |

**Punto abierto de esta vista.** El contenedor de evaluación no tiene red, pero el runtime necesita llegar al modelo. La evidencia de H2 lo deja sin resolver. Opciones, de más a menos restrictiva:

1. Retransmisión por stdio: el anfitrión reenvía las peticiones de generación por el mismo canal que ya controla. Requiere un adaptador de modelo dentro de la imagen que hable por ese canal.
2. Red Docker interna con un único destino permitido: un proxy en el anfitrión que solo acepta la ruta de generación del modelo fijado.
3. Publicar el puerto del servidor de modelo al contenedor sin filtro. No se recomienda: da al candidato un servicio completo con el que hablar.

El criterio para elegir está en [06](06-plan-de-etapas.md) §H2 y la amenaza asociada en [08](08-seguridad-y-amenazas.md) A7.

## 4. Componentes del núcleo (C4 nivel 3)

### 4.1 Módulos actuales

| Módulo (`alaira-core/src`) | Responsabilidad | Capa | Dependencias externas |
|---|---|---|---|
| `protocol/` | Condiciones del experimento, plan de ejecución, métricas y estadística pareada | Dominio | Ninguna |
| `gate/gate.ts` | Regla de aceptación R1–R5 | Dominio | Ninguna |
| `gate/promote.ts` | Promoción, rollback y reconciliación del puntero | Aplicación | Ledger y almacén de perfiles |
| `profile/` | Manifiesto de superficies, admisión de diffs, verificación de integridad | Dominio + acceso a archivos | Sistema de archivos |
| `tasks/` (manifest, catalog, partitions, verifiers, canonical) | Tareas, particiones y verificadores deterministas | Dominio | Sistema de archivos al cargar |
| `tasks/campaign-evaluator.ts`, `sealed-runner.ts` | Repeticiones, comparabilidad, conteos R5, checkpoint sellado | Aplicación | Puertos de `ports.ts` |
| `tasks/ports.ts` | Interfaces que implementa el anfitrión | Puertos | Ninguna |
| `tasks/isolation.ts`, `runs.ts`, `git-snapshot.ts` | Ejecución en Docker, cola durable, captura con Git | Adaptadores | Docker, SQLite, Git |
| `ledger/` | Ledger de experimentos y marcas de verificación | Adaptador de persistencia + reglas de validación | SQLite |
| `userland/` | Almacén de perfiles, puntero activo, overlays, preflight de herramientas, guards, verificadores | Aplicación + adaptadores | Sistema de archivos |
| `proposer/miner.ts` | Agrupar fallos de held-in en evidencia | Dominio | Ninguna |
| `proposer/contracts.ts` | Contrato `ProposerSession` y política de edición | Puertos | Ninguna |
| `proposer/worktree.ts` | Worktrees de candidatos | Adaptador | Git |
| `loop/loop.ts` | Algoritmo de la campaña | Aplicación | Todo lo anterior |
| `loop/journal.ts` | Progreso durable y reanudación | Adaptador de persistencia | SQLite |
| `hosts/dsh-sdk/` | Evaluador que habla con DSH por JSON-RPC, en proceso local o en Docker | Adaptadores | Proceso hijo, Docker |
| `schema.ts`, `util.ts` | Validación estricta y utilidades | Compartido | Ninguna |

### 4.2 Regla de dependencias

```mermaid
flowchart LR
    adapt["Adaptadores<br/>SQLite · Git · Docker · DSH SDK · OTel · LangChain"]
    app["Aplicación<br/>bucle · evaluación de campaña · promoción"]
    port["Puertos<br/>interfaces"]
    dom["Dominio<br/>regla · estadística · particiones · manifiestos · minería"]

    adapt --> port
    adapt --> dom
    app --> port
    app --> dom
    port --> dom
```

- El **dominio** no importa nada fuera de sí mismo: sin archivos, sin reloj, sin procesos. Son funciones puras sobre datos.
- La **aplicación** orquesta el dominio y solo conoce el exterior a través de **puertos**.
- Los **adaptadores** implementan puertos y son los únicos que tocan SQLite, Git, Docker, procesos o la red.
- Solo la **raíz de composición** (CLI, panel o plugin anfitrión) conoce adaptadores concretos y los conecta.

Hoy esta regla se cumple hacia fuera (el núcleo no importa DSH ni npm, verificado por `scripts/check-imports.mjs`) pero no hacia dentro: varios módulos mezclan capas. Las brechas están en §10 y la forma de cerrarlas sin una reescritura, en [03](03-principios-de-diseno.md) §6.

### 4.3 Puertos

| Puerto | Qué abstrae | Implementaciones | Estado |
|---|---|---|---|
| `TaskEvaluatorPort` | Ejecutar una tarea con un harness y devolver resultado y costo | `DshSdkTaskEvaluator`, `DockerDshSdkTextEvaluator`; `ModelTaskEvaluator` en DSH | Implementado |
| `ProposerSession` | Proponer un candidato a partir de evidencia | Adaptador de modelo en DSH; Hermit y LangGraph en [05](05-integraciones.md) | Implementado (DSH); propuesto (resto) |
| `ModelDriverPort` | Identidad verificable del modelo servido | Drivers locales del conector | Implementado |
| `AuditReaderPort` | Leer denegaciones de política ocurridas durante una evaluación | Plugin de auditoría del conector | Implementado |
| `EvaluationAuthorityPort` | Revocar una evaluación en curso | Anfitrión | Implementado |
| `CampaignEventSink` | Publicar eventos de campaña para observabilidad | JSONL, OTLP, LangSmith ([04](04-observabilidad-y-trazabilidad.md)) | Propuesto |
| `Clock`, `IdSource` | Tiempo e identificadores, para pruebas deterministas | Sistema; dobles de prueba | Propuesto |
| `LedgerStore`, `JournalStore`, `ProfileStore`, `EvidenceStore` | Persistencia sin atarse a SQLite ni a rutas | Las clases actuales, extraídas tras una interfaz | Propuesto |
| `IsolationRunner` | Ejecutar un script o un runtime confinado | Docker hoy; otro motor mañana | Parcial: existe la clase, falta la interfaz |
| `VersionControl` | Crear worktrees, calcular diffs, fusionar | Git | Propuesto |

## 5. Vista de ejecución

### 5.1 Una ronda de campaña

```mermaid
sequenceDiagram
    autonumber
    participant L as Bucle
    participant E as Evaluador de campaña
    participant M as Minero
    participant P as Proponente
    participant A as Admisión
    participant G as Compuerta
    participant R as Promoción
    participant D as Ledger y journal

    L->>E: evaluar perfil base (held-in y held-out)
    E-->>L: métricas, costo, conteos, huella de comparabilidad
    L->>D: anotar costo de la base
    L->>M: fallos de held-in
    M-->>L: paquete de evidencia
    loop K candidatos
        L->>P: proponer(evidencia, política de edición)
        P-->>L: diff + registro de auditoría
        L->>A: ¿el diff toca solo superficies editables y cabe en el presupuesto?
        A-->>L: admitido o denegado (R4)
        L->>E: evaluar candidato desde el mismo digest base
        E-->>L: métricas, costo, conteos
        L->>G: decidir (base, candidato)
        G-->>L: aceptar o rechazar con códigos R1–R5
        L->>D: registrar decisión
    end
    alt hay aceptados
        L->>R: preparar promoción (y fusionar si hay varios)
        R->>D: aceptación + marca de verificación en una transacción
        R->>R: mover el puntero activo
    else ninguno
        L->>D: registrar "se conserva la base"
    end
```

### 5.2 Promoción con recuperación ante caída

El orden es: (1) intención en el journal, (2) aceptación y marca en el ledger en una sola transacción, (3) cambio del puntero activo. Si el proceso cae entre (2) y (3), al reanudar se compara el puntero con la última promoción verificada del ledger y se completa o se revierte; nunca se promueve dos veces. Esta reconciliación está implementada (`gate/promote.ts`) y probada con dobles; falta demostrarla con un modelo real (H3).

### 5.3 Evaluación de una tarea

```mermaid
sequenceDiagram
    participant C as Evaluador de campaña
    participant V as Evaluador SDK
    participant K as Docker
    participant T as Runtime DSH
    participant X as Verificador (proceso hijo)

    C->>V: evaluar(tarea, ruta de modelo, patches del candidato)
    V->>K: crear contenedor desechable con imagen fijada
    V->>T: initialize(cwd, proveedor, modelo, tope de tokens)
    V->>T: session/prompt(instrucciones de la tarea)
    T-->>V: eventos de sesión (mensajes, uso, fin de turno)
    T-->>V: estado: inactivo
    V->>K: destruir contenedor y confirmar limpieza
    V->>X: verificar(artefacto)
    X-->>V: resultado determinista
    V-->>C: resultado + costo (incompleto si falta algún dato)
```

## 6. Vista de despliegue

| Elemento | Dónde corre | Notas |
|---|---|---|
| Producto (DSH con el conector) | Proceso Node en Windows, interfaz web local en `127.0.0.1` | Es lo que la persona usa a diario |
| Campaña (`alaira-core` + raíz de composición) | Proceso Node aparte | No debe compartir proceso con el agente que evalúa |
| Evaluaciones | Un contenedor Docker por tarea, sin red, usuario sin privilegios, raíz de solo lectura | Imagen fijada por digest; nunca se descarga en caliente |
| Modelo | Un único servidor en el anfitrión | Con 4 GB de VRAM solo cabe un modelo; producto y campaña no cargan modelos a la vez. La campaña debe tomar el bloqueo de GPU existente o negarse a empezar |
| Datos | Carpeta de Alaira dentro del home de DSH (`alaira/`) | Los almacenes del evaluador (tareas selladas, presupuesto) deben vivir en una raíz distinta de la que ve el proponente |

## 7. Conceptos transversales

| Concepto | Regla |
|---|---|
| **Identidad por digest** | Perfil, tarea, catálogo, particiones, plan de generación, modelo, evaluador e imagen se identifican por SHA-256. Dos evaluaciones son comparables solo si coinciden todos los digests que definen el experimento. |
| **Configuración** | Entra por la raíz de composición como un objeto validado con `schema.ts`. El núcleo no lee variables de entorno ni archivos de configuración por su cuenta. |
| **Errores** | Un error que ocurre tras gastar tokens debe conservar el costo (`CostBearingError`). Los errores hacia la persona llevan un código estable; el texto del proveedor no se persiste. |
| **Tiempo y aleatoriedad** | Se inyectan (`Clock`, `IdSource`, semillas derivadas). Ninguna función de dominio llama a `Date.now()` ni a `Math.random()`. |
| **Concurrencia** | Una campaña a la vez por almacén. Las evaluaciones son secuenciales mientras haya una sola GPU. |
| **Persistencia y migraciones** | Cada almacén declara su versión de esquema y rechaza versiones desconocidas. Un cambio de esquema viene con migración y prueba de ida. |
| **Privacidad** | Ningún texto de tareas reservadas, prompts ni salidas del modelo entra al ledger, a los eventos exportables ni a las trazas (ver [04](04-observabilidad-y-trazabilidad.md) §5). |
| **Compatibilidad con DSH** | Todo lo que se sabe de DSH está en `hosts/dsh-sdk` (protocolo) y en el conector (plugins). Una suite de conformidad por versión dice si una versión nueva sirve. |

## 8. Cómo se extiende sin modificar

| Para añadir… | Se implementa… | No se toca… |
|---|---|---|
| Otro anfitrión (no DSH) | `TaskEvaluatorPort` y, si aplica, `ModelDriverPort` | Bucle, compuerta, ledger |
| Otro método de propuesta | `ProposerSession` | Bucle, compuerta |
| Otro destino de observabilidad | `CampaignEventSink` | Bucle |
| Otra regla de aceptación | Una regla nueva en la lista de la compuerta (ver [03](03-principios-de-diseno.md) §2) | Las reglas existentes |
| Otro tipo de tarea | Un verificador y su modalidad en el manifiesto | Evaluador de campaña |
| Otro motor de aislamiento | `IsolationRunner` | Evaluadores |

## 9. Decisiones

### Adoptadas

- **ADR-D1** Integración modular y alcance visual.
- **ADR-D2** Motores y runtimes.
- **ADR-D3** Arquitectura híbrida para la automejora.
- **ADR-D4 a ADR-D11** Las propuestas P1–P8 de la tabla siguiente, adoptadas el 2026-11-16. Ninguna está implementada todavía; cada ADR dice qué evidencia la da por cumplida.

### Adoptadas por esta suite el 2026-11-16

| Id | ADR | Decisión | Alternativa descartada | Motivo |
|---|---|---|---|---|
| P1 | [D4](../../planificacion/decisiones/ADR-D4.md) | Una **raíz de composición propia**: un ejecutable `alaira` fuera del fork que conecta núcleo, conector SDK, almacenes y exportadores | Seguir componiendo dentro de un plugin de DSH (`host-start.ts`) | El evaluador y la regla no deben compartir proceso con el agente evaluado; además reduce el código Alaira dentro del fork |
| P2 | [D5](../../planificacion/decisiones/ADR-D5.md) | **Capas internas explícitas** (dominio, aplicación, puertos, adaptadores) verificadas por un script | Dejar la estructura por módulo funcional | Hoy nada impide que la regla de aceptación importe SQLite; ver [03](03-principios-de-diseno.md) |
| P3 | [D6](../../planificacion/decisiones/ADR-D6.md) | **Eventos de campaña** como única fuente de observabilidad, con exportadores opcionales | Instrumentar cada módulo con un SDK de trazas | Mantiene el núcleo sin dependencias y deja la exportación como adaptador |
| P4 | [D7](../../planificacion/decisiones/ADR-D7.md) | **Convenciones semánticas GenAI de OpenTelemetry** para nombrar trazas y atributos | Esquema propio | Interoperabilidad con colectores, LangSmith y otras herramientas sin traducir |
| P5 | [D8](../../planificacion/decisiones/ADR-D8.md) | **LangChain, LangGraph y LangSmith solo como adaptadores opcionales**, en paquetes separados | Construir el bucle sobre LangGraph | El núcleo debe seguir sin dependencias y el control del flujo es parte de lo que no se delega; ver [05](05-integraciones.md) |
| P6 | [D9](../../planificacion/decisiones/ADR-D9.md) | **Mover `hosts/dsh-sdk` a un paquete propio** (`alaira-host-dsh`) cuando se estabilice | Dejarlo dentro del núcleo | Es un adaptador: su ritmo de cambio es el de DSH, no el del núcleo |
| P7 | [D10](../../planificacion/decisiones/ADR-D10.md) | **Reglas de la compuerta como lista de objetos** con identificador, en vez de una función con condicionales | Mantener `evaluateGate` como está | Permite añadir o desactivar reglas para ablaciones sin editar la función y deja cada regla probada por separado |
| P8 | [D11](../../planificacion/decisiones/ADR-D11.md) | **Raíz del evaluador separada** de la raíz que ve el proponente, con permisos de sistema operativo | Confiar en validación de rutas | La validación de rutas no detiene a un proceso con acceso al disco |

Cada ADR tiene contexto, alternativas, consecuencias, tareas afectadas y la evidencia que lo dará por cumplido, como pide `planificacion/decisiones/README.md`.

## 10. Brechas entre lo que hay y esta arquitectura

Lista honesta de lo que hoy no cumple lo descrito arriba. Cada brecha tiene su etapa en el [plan](06-plan-de-etapas.md).

| # | Brecha | Evidencia | Etapa |
|---|---|---|---|
| B1 | La composición vive en un plugin de DSH (`packages/alaira/self-improving/src/host-start.ts`, más de 700 líneas), en el mismo proceso que el agente | Código | E7 (P1) |
| B2 | El evaluador que usa el producto (`ModelTaskEvaluator`) es un bucle propio, no el agente de DSH; el evaluador por SDK existe pero es experimental | README del núcleo | H2 |
| B3 | Adaptadores dentro de módulos de dominio: `tasks/` contiene Docker, SQLite y Git junto a manifiestos y particiones | §4.1 | E6 (P2) |
| B4 | `loop.ts` tiene 867 líneas y una función de unas 400; `campaign-evaluator.ts`, 552 | Código | E6 |
| B5 | El núcleo no emite eventos ni registros; solo se puede saber qué pasó leyendo el journal y el ledger | Búsqueda en el código | E5 (P3) |
| B6 | El evaluador SDK no puede fijar semilla ni temperatura, y su huella identifica rutas, no bytes | README del núcleo, evidencia H2 | H2 |
| B7 | El costo con subagentes no se contabiliza completo | Evidencia H2 | H2 |
| B8 | Quedan 20 archivos modificados en `packages/core`, `packages/llm/llm` y `packages/api` del fork | Evidencia H2 | H2 |
| B9 | El contenedor de evaluación aún no llega al modelo; no admite patches de candidato ni tareas de archivos | README del núcleo | H2–H3 |
| B10 | La separación entre la raíz del proponente y la del evaluador depende de validación de rutas | Reporte del 11-nov (I1–I3 parciales) | H3 (P8) |
| B11 | No hay CLI ni informe de campaña para personas | — | E7 |
| B12 | Estilo de código heterogéneo: varios archivos heredados no siguen el formato del resto | Código | E6 |
