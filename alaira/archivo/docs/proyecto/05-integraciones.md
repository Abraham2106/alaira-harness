# 05 — Integraciones

Cómo conectar herramientas externas —LangChain, LangGraph, LangSmith, Hermit, GEPA/DSPy, colectores OpenTelemetry— sin que el núcleo dependa de ellas. Todo es **propuesto**; ninguna integración existe todavía.

## 1. Regla general

> Una integración puede **proponer** u **observar**. Nunca **decide**.

Las decisiones (qué se evalúa, con qué tareas, si se acepta, qué se despliega) son del núcleo y no se delegan. De ahí salen cuatro reglas:

1. **Fuera del núcleo.** Cada integración es un paquete aparte (`alaira-langchain`, `alaira-otel`, `alaira-hermit`) que depende del núcleo, nunca al revés. El núcleo sigue sin dependencias.
2. **Por un puerto.** Una integración implementa `ProposerSession`, `CampaignEventSink` o `TaskEvaluatorPort`. Si necesita algo que ningún puerto ofrece, primero se discute el puerto.
3. **Opcional y apagada por defecto.** Alaira funciona completo sin ninguna. Activar una es configuración explícita.
4. **Su salida no es de confianza.** Lo que devuelve un proponente externo pasa por la misma admisión, las mismas pruebas y la misma compuerta que cualquier candidato.

## 2. Dónde encaja cada herramienta

| Herramienta | Qué es | Puerto | Uso en Alaira | Qué no hace |
|---|---|---|---|---|
| **LangChain** (JS) | Biblioteca para componer llamadas a modelos, prompts y analizadores de salida | `ProposerSession` | Escribir un proponente como una cadena: evidencia → prompt → modelo → diff estructurado | No ejecuta el bucle ni evalúa |
| **LangGraph** (JS o Python) | Grafos con estado para agentes de varios pasos | `ProposerSession` | Un proponente de varios pasos: diagnosticar, redactar, autocomprobar, emitir | No sustituye al bucle de campaña (ver §4) |
| **LangSmith** | Plataforma de trazas y evaluación | `CampaignEventSink` (vía OpenTelemetry) | Ver trazas de campañas; comparar corridas | No recibe tareas reservadas; no es la fuente de verdad |
| **Colector OpenTelemetry** | Receptor y enrutador de trazas y métricas | `CampaignEventSink` | Destino local de trazas; filtrado antes de reenviar | — |
| **Hermit** | Marco en Python para evolucionar adaptadores de harness | Protocolo de proponente externo (§6) | Usar sus métodos (GEPA, SkillOpt, ACE…) como proponentes | Su aceptación por estructura no reemplaza la compuerta |
| **GEPA / DSPy** | Optimizadores de prompts | Protocolo de proponente externo | Igual que Hermit, directamente o a través de él | Igual |
| **MCP** | Protocolo para exponer herramientas a agentes | Superficie editable `tools` | Una herramienta del perfil puede ser un servidor MCP, con sus pruebas | No se usa como canal de control de Alaira |

## 3. LangChain

### 3.1 Proponente como cadena

Un adaptador `LangChainProposerSession` implementa `ProposerSession`:

```mermaid
flowchart LR
    ev["Paquete de evidencia<br/>+ política de edición<br/>+ archivos editables"] --> pr["Plantilla de prompt"]
    pr --> mo["Modelo de chat<br/>(servidor local compatible)"]
    mo --> pa["Analizador de salida estructurada"]
    pa --> va["Validación con schema.ts"]
    va --> ca["Candidato:<br/>parches + registro de auditoría"]
```

Requisitos del adaptador:

- **Modelo local.** Se conecta al servidor del modelo fijado mediante su interfaz compatible con el formato de chat estándar. No se añade ningún proveedor en la nube por defecto.
- **Costo.** Lee el uso de tokens que devuelve cada respuesta y lo acumula en `ModelTokenCost`. Si una respuesta no trae uso, el costo se marca incompleto; el adaptador no estima.
- **Semilla y temperatura.** Recibe la semilla derivada por el núcleo (`deriveProposerSeed`) y la pasa al modelo. Si el modelo no admite semilla, el adaptador lo declara y la campaña lo registra como no reproducible.
- **Salida.** El resultado del analizador se valida de nuevo con el esquema del núcleo. Un JSON inválido es un fallo de propuesta (`AUDIT_INVALID`), no una excepción sin tipo.
- **Cancelación.** `cancel()` aborta la llamada en curso.
- **Entrada no confiable.** La evidencia proviene de salidas de un modelo; el prompt la presenta como datos, no como instrucciones (el proponente actual ya lo hace).

### 3.2 Observación

LangChain permite registrar manejadores que reciben el inicio y el fin de cada llamada. Un manejador puente los convierte en eventos `model.call` del `CampaignEventSink`. Así las llamadas del proponente aparecen en la misma traza que el resto de la campaña, sin activar ningún servicio externo.

### 3.3 Lo que hay que verificar al implementar

Las interfaces de LangChain JS cambian entre versiones. Antes de escribir el adaptador se fija una versión y se comprueba en su [referencia](https://reference.langchain.com/javascript/): el nombre del campo de uso de tokens en la respuesta, la forma de pedir salida estructurada, cómo se pasa la semilla al modelo y la interfaz de los manejadores. El paquete del adaptador fija esa versión exacta.

## 4. LangGraph

### 4.1 Uso recomendado: proponente de varios pasos

Un grafo con nodos *diagnosticar → redactar → autocomprobar → emitir* suele producir mejores candidatos que una sola llamada, porque puede descartar un borrador que no toca la firma de fallo objetivo. El grafo se envuelve en un `ProposerSession` igual que la cadena de §3.

- El estado del grafo vive solo durante una propuesta. No hace falta persistirlo: si la campaña se reanuda, la propuesta se repite con la misma semilla.
- Si se quiere memoria entre rondas (qué se intentó ya y por qué se rechazó), esa memoria la entrega el **núcleo** como parte de la evidencia, filtrada a held-in. El grafo no guarda historia por su cuenta, porque esa historia podría contener señales de held-out.

### 4.2 Uso no recomendado: el bucle de campaña como grafo

Es tentador modelar la campaña (evaluar → minar → proponer → validar → promover) como un grafo con puntos de control. No se recomienda:

| Motivo | Detalle |
|---|---|
| Dos fuentes de verdad | El journal y el ledger ya dan reanudación y registro inviolable. El punto de control de un grafo sería un segundo estado que habría que mantener coherente. |
| Dependencia en el camino crítico | El bucle es parte de lo que el optimizador no puede tocar; debe ser pequeño, auditable y sin dependencias. |
| Semántica de fallo | El bucle falla cerrado y contabiliza costos parciales de una forma específica; habría que reimplementarla dentro del grafo. |

Si en el futuro se quiere una vista de la campaña como grafo, se construye **leyendo** los eventos, no ejecutando sobre el grafo.

### 4.3 Aprobación humana

LangGraph ofrece pausas para intervención humana. En Alaira, la aprobación humana antes de promover —si se quiere— es una opción del núcleo: la promoción queda "preparada" en el journal hasta que alguien la confirma. Es la misma maquinaria que ya separa preparar de confirmar una promoción.

## 5. LangSmith y OpenTelemetry

### 5.1 Envío de trazas

El exportador `alaira-otel` convierte eventos en trazas ([04](04-observabilidad-y-trazabilidad.md) §4) y las envía por OTLP. LangSmith acepta OTLP: según su [documentación](https://docs.langchain.com/langsmith/trace-with-opentelemetry), el extremo es la URL de la API más `/otel`, y el exportador añade por sí mismo la ruta de la señal; duplicarla produce un error 404.

Topología recomendada:

```mermaid
flowchart LR
    a["alaira-otel"] -->|"OTLP local"| c["Colector OpenTelemetry<br/>en el equipo"]
    c -->|"filtro y redacción"| l["LangSmith<br/>(nube o autoalojado)"]
    c --> f["Archivo local"]
```

El colector intermedio permite eliminar atributos antes de reenviar; LangSmith documenta ese [patrón de redacción](https://docs.langchain.com/langsmith/otel-gateway-trace-redaction). Así hay un único punto donde revisar qué sale del equipo.

### 5.2 Reglas de uso

- **Enviar a la nube saca datos del equipo.** Va contra el valor por defecto del proyecto (telemetría apagada). Solo se activa de forma explícita, y el informe de la campaña lo deja escrito.
- **Nunca se suben tareas reservadas.** Ni como conjuntos de datos ni dentro de trazas. Si se usa la función de conjuntos de datos y experimentos de LangSmith, solo con tareas de held-in.
- **LangSmith no es la fuente de verdad.** Las decisiones se verifican en el ledger. Una traza perdida no cambia ningún resultado.
- **Sin contenido.** Las trazas no llevan prompts ni salidas (04 §5), así que en LangSmith se verá estructura, tiempos, tokens y decisiones, no texto.
- Para quien no quiera nube: una instancia autoalojada o cualquier otro backend compatible con OTLP cumple el mismo papel.

## 6. Protocolo de proponente externo

Hermit, GEPA, DSPy o un grafo de LangGraph en Python tienen algo en común: corren en otro lenguaje y no se confía en ellos. En vez de una integración por herramienta, se define **un protocolo neutral** y un adaptador `ExternalProposerSession` que lo habla.

```mermaid
sequenceDiagram
    participant N as Núcleo
    participant X as Adaptador externo
    participant K as Contenedor (sin red, sin GPU propia)
    participant P as Programa proponente

    N->>X: proposeCandidate(k)
    X->>K: crear contenedor con imagen fijada
    X->>K: montar /in (solo lectura) y /out (escritura)
    K->>P: ejecutar
    P-->>K: escribe /out/patches y /out/audit.json
    X->>K: destruir y confirmar limpieza
    X->>X: validar salida con schema.ts
    X-->>N: candidato (o error tipado)
```

**Entrada** (`/in`, solo lectura):

| Archivo | Contenido |
|---|---|
| `evidence.json` | Paquete de evidencia de held-in: firmas de fallo, comprobaciones fallidas, fragmentos acotados, métricas de held-in |
| `policy.json` | Raíces editables, elementos fijos, presupuesto de archivos y bytes |
| `editable/` | Copia de los archivos editables del perfil base |
| `request.json` | Índice del candidato, semilla, tope de tokens y de tiempo, dirección del modelo si se le concede |

**Salida** (`/out`):

| Archivo | Contenido |
|---|---|
| `patches/` | Archivos resultantes, con las mismas rutas relativas que `editable/` |
| `audit.json` | Firma objetivo, superficie, efecto esperado, riesgos de regresión |
| `usage.json` | Tokens consumidos por llamada; si falta, el costo es incompleto |

Reglas:

- El contenedor no tiene red. Si el proponente necesita el modelo, se le da la misma vía limitada que al ejecutor (02 §3), con su propio tope de tokens.
- Tiempo y tamaño de salida acotados; superarlos es un fallo de propuesta.
- Nada de lo que hay en `/in` procede de held-out ni de la partición sellada. Lo garantiza el núcleo, no el adaptador.
- La imagen se identifica por digest y forma parte del manifiesto de la corrida.

### 6.1 Hermit sobre este protocolo

| Concepto de Hermit | Equivalente en Alaira |
|---|---|
| Adaptador (árbol de archivos) | Perfil de harness (`userland/`) |
| `.hermit/adapter.yaml`: `learnable` / `fixed` | Manifiesto de superficies: raíces editables y elementos fijos |
| Material de aprendizaje | Paquete de evidencia (solo held-in) |
| Evolver (`step`) | Programa proponente |
| Comprobación de especificación del Trainer | Admisión por manifiesto |
| `hermit eval` con none / root / final | Condiciones C0 y C1 del protocolo ([09](09-protocolo-experimental.md)) |
| Aceptación | **No hay equivalente**: Hermit acepta por estructura y deja el rendimiento al método; Alaira exige la compuerta R1–R5 |

El programa proponente para Hermit traduce `/in` al formato de adaptador y material de Hermit, ejecuta un paso del Evolver elegido y traduce el resultado a `/out`. La documentación de Hermit indica que los aprendices confinados requieren Linux con bubblewrap y que Windows no figura entre las plataformas soportadas; por eso corre siempre dentro del contenedor.

Fuentes: [repositorio](https://github.com/Infini-AI-Lab/hermit), [manifiesto del adaptador](https://infini-ai-lab.github.io/hermit/docs/framework/adapter-manifest.html), [Evolver](https://infini-ai-lab.github.io/hermit/docs/framework/evolver.html), [límites](https://infini-ai-lab.github.io/hermit/docs/reference/compatibility.html).

## 7. Qué elegir

| Necesidad | Opción |
|---|---|
| Un proponente simple con el modelo local, sin instalar nada | El adaptador integrado (el que ya existe en el conector) |
| Iterar rápido sobre prompts de propuesta en TypeScript | LangChain (§3) |
| Un proponente que razona en varios pasos | LangGraph (§4.1) |
| Comparar métodos publicados (GEPA, SkillOpt, ACE…) | Hermit por el protocolo externo (§6) |
| Ver trazas en una interfaz | Colector local + cualquier backend OTLP; LangSmith si se acepta la nube o se autoaloja |
| Solo un registro local | El archivo de eventos, sin ninguna integración |

## 8. Riesgos propios de las integraciones

| Riesgo | Control |
|---|---|
| Una dependencia arrastra cientos de paquetes al camino crítico | Paquete aparte; el núcleo no la importa; versión exacta fijada |
| La integración cambia de interfaz | Suite de contrato del puerto + pruebas del adaptador contra la versión fijada |
| Fuga de tareas reservadas a un servicio externo | Reglas de 04 §5; colector con redacción; prueba del canario |
| Un proponente externo devuelve algo malicioso | Contenedor sin red, validación de salida, admisión, pruebas de herramientas y compuerta |
| Costos no contabilizados | Sin `usage.json` o sin uso por respuesta, el costo es incompleto y R3 rechaza |
| Inyección a través de la evidencia | La evidencia se presenta como datos; lo que salga sigue pasando por admisión |

## 9. Criterios de aceptación

- [ ] El núcleo sigue pasando `check-imports` con todas las integraciones instaladas.
- [ ] Cada adaptador de proponente pasa la suite de contrato de `ProposerSession` (propone, cancela, reporta costo o lo marca incompleto, falla con error tipado).
- [ ] Un candidato de un proponente externo recorre admisión → evaluación → compuerta igual que uno integrado, y queda en el ledger con el identificador del proponente.
- [ ] Con el exportador activo hacia un colector local, una campaña de prueba aparece como una traza completa.
- [ ] La prueba del canario pasa con cada integración activa.
- [ ] Desinstalar cualquier integración no rompe una campaña con el proponente integrado.
