# 04 — Observabilidad y trazabilidad

**Observabilidad**: poder saber qué está haciendo y qué hizo el sistema mirándolo desde fuera. **Trazabilidad**: poder seguir el hilo desde un resultado hasta su causa, y desde un requisito hasta su prueba.

Todo este documento es **propuesto**, salvo donde se indica lo que ya existe.

## 1. Preguntas que debe responder

| # | Pregunta | Quién la hace |
|---|---|---|
| Q1 | ¿En qué paso está la campaña y cuánto ha gastado? | Quien la lanzó |
| Q2 | ¿Por qué se aceptó o rechazó este candidato? | Quien revisa el resultado |
| Q3 | ¿De dónde salió el perfil que está activo? | Quien audita |
| Q4 | ¿Estas dos evaluaciones son comparables? | Quien analiza el experimento |
| Q5 | ¿Dónde se fue el tiempo y los tokens? | Quien optimiza costos |
| Q6 | ¿Algún candidato intentó algo prohibido? | Quien vela por la seguridad |
| Q7 | ¿Qué prueba respalda que el requisito X se cumple? | Quien cierra un hito |

## 2. Qué existe hoy

| Fuente | Qué guarda | Limitación |
|---|---|---|
| Ledger de experimentos (`ledger/`) | Una entrada por candidato decidido y una marca por promoción, encadenadas por hash | Solo decisiones; no dice qué pasó dentro de una evaluación |
| Journal de campaña (`loop/journal.ts`) | Pasos de cada ronda para poder reanudar | Pensado para recuperación, no para consulta |
| Observaciones por tarea (`tasks/campaign-evidence.ts`) | Estado, costo y uso por tarea, repetición y semilla | Sin relación con el tiempo ni con las llamadas al modelo |
| Auditoría del conector (plugin en DSH) | Decisiones de política de herramientas | Vive en DSH; el núcleo solo la lee |
| Registro de sesión de DSH | Mensajes, uso y fin de turno de cada sesión | Queda en el home desechable de cada evaluación y se borra |
| Panel de linaje | Rondas, perfil activo y marcas | Solo lectura de ledger y puntero |

Lo que falta: una línea de tiempo común, identificadores que enlacen estas fuentes, métricas agregadas y un informe por campaña. El núcleo no emite eventos ni registros (brecha B5 de [02](02-arquitectura.md)).

## 3. Diseño: eventos primero

El núcleo publica **eventos de campaña** a través de un puerto. Todo lo demás (archivo, trazas, métricas, panel) se deriva de esos eventos en adaptadores. Así el núcleo sigue sin dependencias y la instrumentación no se dispersa por el código.

```mermaid
flowchart LR
    core["Núcleo<br/>(bucle, evaluador, compuerta)"] -->|"publica"| sink["CampaignEventSink<br/>(puerto)"]
    sink --> jsonl["Archivo JSONL<br/>(por defecto)"]
    sink --> otel["Exportador OpenTelemetry<br/>(opcional)"]
    sink --> panel["Panel en vivo<br/>(opcional)"]
    otel --> col["Colector OTLP"]
    col --> ls["LangSmith u otro backend"]
    jsonl --> rep["Informe de campaña"]
```

### 3.1 Puerto

```ts
interface CampaignEvent {
  readonly schemaVersion: 1
  readonly eventId: string            // único
  readonly at: string                 // ISO 8601, del Clock inyectado
  readonly type: CampaignEventType
  readonly campaignId: string
  readonly roundNumber?: number
  readonly candidateId?: string
  readonly evaluationId?: string
  readonly spanId?: string            // ver §4
  readonly parentSpanId?: string
  readonly attributes: Readonly<Record<string, string | number | boolean | null>>
}

interface CampaignEventSink {
  /** No lanza: un fallo de observabilidad nunca detiene ni altera una campaña. */
  publish(event: CampaignEvent): void
  flush(): Promise<void>
}
```

Reglas del puerto:

- Publicar es síncrono y barato; los adaptadores hacen cola por dentro.
- Un sumidero que falla se registra una vez y se desactiva; la campaña sigue.
- Los eventos **no son la fuente de verdad** de las decisiones: lo es el ledger. Si se pierde el archivo de eventos, las decisiones siguen siendo verificables.
- Los atributos son planos y de tipos simples, para que cualquier backend los acepte.

### 3.2 Catálogo de eventos

| Tipo | Cuándo | Atributos principales |
|---|---|---|
| `campaign.started` / `campaign.stopped` | Inicio y fin | configuración resumida, digests del plan, motivo de parada |
| `round.started` / `round.finished` | Cada ronda | número, decisión, aceptados, rechazados |
| `evaluation.started` / `evaluation.finished` | Base o candidato | `evaluationId`, digest del perfil, particiones, costo, conteos R5, comparable sí/no |
| `task.started` / `task.finished` | Cada tarea y repetición | partición, **identificador opaco** de tarea, repetición, semilla, estado, tokens, duración |
| `model.call` | Cada llamada al modelo observada | proveedor, modelo, tokens de entrada y salida, motivo de fin |
| `tool.call` | Cada herramienta ejecutada | nombre, resultado (ok, error, denegada), duración |
| `policy.denied` | Una denegación de política | clase de herramienta, regla; cuenta para R2 |
| `evidence.mined` | Tras minar fallos | número de grupos, firmas (hash), tareas de held-in implicadas |
| `proposal.started` / `proposal.finished` | Cada propuesta | índice, semilla derivada, superficie objetivo, archivos y bytes del diff, costo |
| `admission.decided` | Admisión del diff | admitido o denegado, motivo |
| `preflight.finished` | Pruebas de herramientas del candidato | resultado |
| `gate.decided` | Decisión de la compuerta | decisión, códigos R1–R5, deltas held-in y held-out |
| `merge.finished` | Fusión de aceptados | candidatos fusionados, resultado de la revalidación |
| `promotion.prepared` / `promotion.committed` | Promoción | digest anterior y nuevo, digest de la marca |
| `rollback.committed` | Reversión | de, a, motivo |
| `sealed.checkpoint` | Consulta sellada | identificador del checkpoint, presupuesto restante; **sin métricas** en el evento |
| `invariant.violation` | Intento bloqueado | invariante (I1–I5), origen |
| `budget.exhausted`, `evaluation.interrupted` | Paradas anómalas | etapa, código de error |

## 4. Trazas

Una traza por campaña. Los intervalos (spans) se construyen a partir de los eventos `*.started` y `*.finished`.

```mermaid
flowchart TB
    c["campaign"] --> r["round N"]
    r --> eb["evaluation · base"]
    r --> pr["proposal · candidato k"]
    r --> ec["evaluation · candidato k"]
    r --> gd["gate"]
    r --> pm["promotion"]
    eb --> t1["task · repetición"]
    ec --> t2["task · repetición"]
    t1 --> ia["invoke_agent · ejecutor"]
    ia --> ch["chat · modelo"]
    ia --> et["execute_tool · herramienta"]
    t1 --> vf["verify"]
    pr --> ip["invoke_agent · proponente"]
    ip --> ch2["chat · modelo"]
```

### 4.1 Convenciones de nombres

Para lo que tiene que ver con modelos, agentes y herramientas se usan las [convenciones semánticas de IA generativa de OpenTelemetry](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-spans.md). Para lo propio de Alaira se usa el prefijo `alaira.`.

| Intervalo | Operación / nombre | Atributos |
|---|---|---|
| Llamada al modelo | `gen_ai.operation.name = chat` | modelo solicitado, proveedor, tokens de entrada y salida, motivos de fin |
| Ejecutor o proponente | `gen_ai.operation.name = invoke_agent` | nombre del agente (`executor`, `proposer`), identificador de conversación (el id de sesión de DSH) |
| Herramienta | `gen_ai.operation.name = execute_tool` | nombre de la herramienta |
| Campaña, ronda, evaluación, tarea, compuerta, promoción | `alaira.campaign`, `alaira.round`, … | `alaira.campaign.id`, `alaira.profile.digest`, `alaira.partition`, `alaira.task.ref`, `alaira.gate.decision`, `alaira.gate.reasons`, `alaira.cost.complete` |

Advertencias, verificadas en la fuente:

- Las convenciones GenAI están en estado **Development**: pueden cambiar. Se mudaron a un repositorio propio (`open-telemetry/semantic-conventions-genai`). El exportador debe fijar la versión del esquema que usa (`schema_url`) y los nombres exactos de atributos deben comprobarse contra el [registro de atributos](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/registry/attributes/gen-ai.md) de esa versión al implementar.
- Las convenciones permiten registrar argumentos y resultados de herramientas y el contenido de los mensajes. **Alaira no los registra** (ver §5).
- Los tokens pertenecen al intervalo de la llamada al modelo, no al del agente en proceso.

### 4.2 Trazas a través de procesos

El runtime de DSH corre en otro proceso, dentro de un contenedor, y el protocolo SDK no transporta contexto de traza. Por eso:

- El adaptador del evaluador **construye** los intervalos del ejecutor a partir de los eventos de sesión que ya recibe (`assistant/message` con uso, eventos de herramientas, `turn/end`). No se instrumenta DSH.
- El enlace entre la traza de Alaira y el registro de sesión de DSH es el identificador de sesión, guardado como identificador de conversación.
- Si un evento de sesión no trae tiempos fiables, el intervalo se marca como reconstruido (`alaira.span.reconstructed = true`).

## 5. Privacidad y fugas: qué se puede registrar

La observabilidad no puede convertirse en el canal por el que el proponente ve tareas reservadas, ni por el que sale contenido del equipo.

| Dato | Held-in | Held-out | Sellado |
|---|---|---|---|
| Identificador de tarea en claro | Sí | No: solo un identificador opaco (hash con sal por campaña) | No: solo el del checkpoint |
| Estado por tarea (pasa / falla) | Sí | Sí, en el almacén del anfitrión; en eventos exportables solo agregado | No se exporta |
| Métricas agregadas | Sí | Sí | Solo en el informe final y en el almacén sellado |
| Texto de instrucciones, fixtures, salidas del modelo, argumentos de herramientas | Nunca en eventos, trazas ni ledger | Nunca | Nunca |
| Detalle de verificación (qué comprobación falló) | Sí, acotado, para el minero | No | No |

Reglas:

1. Los eventos pasan por la misma lista de claves prohibidas que ya protege al ledger (`prompt`, `messages`, `transcript`, `taskText`, `toolOutput`, …) antes de escribirse.
2. El archivo de eventos se escribe en la raíz del **evaluador**, que el proponente no puede leer.
3. Ningún exportador de red se activa por defecto. Activarlo es una decisión explícita en la configuración, y su destino aparece en el informe de la campaña.
4. Lo que el proponente recibe sigue saliendo solo de la proyección de held-in que ya existe; nunca del flujo de eventos.
5. Una prueba adversaria comprueba que, tras una campaña con tareas reservadas marcadas con una cadena canario, esa cadena no aparece en eventos, trazas exportadas, ledger ni perfiles.

## 6. Métricas

Se derivan de los eventos; no se instrumentan aparte.

| Métrica | Tipo | Unidad | Dimensiones |
|---|---|---|---|
| `alaira.campaign.rounds` | Contador | rondas | campaña, decisión |
| `alaira.candidates` | Contador | candidatos | campaña, decisión, código de rechazo |
| `alaira.gate.rejections` | Contador | rechazos | regla (R1–R5) |
| `alaira.task.pass_rate` | Medida | proporción | campaña, partición (no sellada), perfil base o candidato |
| `alaira.tokens` | Contador | tokens | campaña, papel (ejecutor, proponente), entrada o salida |
| `alaira.cost.incomplete` | Contador | evaluaciones | motivo |
| `alaira.evaluation.duration` | Histograma | segundos | partición |
| `alaira.task.duration` | Histograma | segundos | modalidad |
| `alaira.model.call.duration` | Histograma | segundos | modelo |
| `alaira.tool.calls` | Contador | llamadas | herramienta, resultado |
| `alaira.policy.denials` | Contador | denegaciones | clase |
| `alaira.invariant.violations` | Contador | intentos | invariante |
| `alaira.budget.remaining` | Medida | tokens | campaña |
| `alaira.sealed.budget.remaining` | Medida | consultas | campaña |
| `alaira.isolation.cleanup_failures` | Contador | fallos | — |

Señales que merecen aviso: cualquier `invariant.violation`; `cleanup_failures` mayor que cero; `cost.incomplete` en más de una evaluación seguida; tasa de éxito de la base que cambia entre rondas sin cambio de perfil (indica no determinismo o deriva del entorno).

## 7. Trazabilidad

### 7.1 Linaje de una decisión

Desde el perfil activo se debe poder recorrer, hacia atrás y sin huecos:

```mermaid
flowchart LR
    act["Perfil activo<br/>(digest)"] --> mark["Marca de verificación"]
    mark --> entry["Entrada del ledger<br/>(aceptación)"]
    entry --> gate["Decisión de la compuerta<br/>(R1–R5, deltas)"]
    gate --> evc["Evaluación del candidato<br/>(evaluationId)"]
    gate --> evb["Evaluación de la base"]
    evc --> obs["Observaciones por tarea"]
    entry --> diff["Diff del candidato<br/>(digest)"]
    diff --> audit["Registro de auditoría del proponente<br/>(firma objetivo, efecto esperado, riesgos)"]
    audit --> sig["Firma de fallo<br/>(paquete de evidencia)"]
    sig --> evb
```

Requisito: existe una operación `explain(profileDigest)` que devuelve este recorrido como datos, y el informe de campaña lo muestra. Hoy los eslabones existen (ledger, marcas, observaciones con `evaluationId`, registro de auditoría del candidato), pero no la operación que los une ni la persistencia del paquete de evidencia por ronda.

Además, cada candidato declara un **efecto esperado**. El informe debe contrastarlo con lo medido: qué tareas de la firma objetivo pasaron de fallar a aprobar. Es la práctica de "contrato falsable" que describe Agentic Harness Engineering ([arXiv:2604.25850](https://arxiv.org/abs/2604.25850)).

### 7.2 De requisito a evidencia

Cada criterio de aceptación del goal se enlaza con la prueba que lo comprueba y con el recibo de su ejecución. La matriz vive en `planificacion/` y se actualiza al cerrar cada hito.

| Requisito | Prueba o comprobación | Evidencia | Estado |
|---|---|---|---|
| H1: el núcleo no importa DSH | `alaira-core/scripts/check-imports.mjs` | Goal, sección H1 | Demostrado |
| H1: sus pruebas pasan sin DSH | `node --test` en `alaira-core` | Goal, sección H1 | Demostrado |
| H2: conformidad en dos versiones | `test/hosts/dsh-sdk-real.test.ts` contra las dos etiquetas | `H2-inventario-sdk-2026-11-16.md` | Parcial |
| H2: delta del fork en cero | `git diff --stat upstream/master -- packages/core packages/llm/llm packages/api` vacío | — | Pendiente (20 archivos) |
| H3: defecto plantado se acepta y promueve | Campaña de control con modelo real | — | Pendiente |
| … | … | … | … |

Regla: un hito no se declara cerrado si alguna fila suya no tiene evidencia enlazada.

### 7.3 Reproducibilidad de una corrida

Cada campaña escribe un **manifiesto de corrida** al empezar: digests del catálogo, particiones, plan de generación, perfil base, modelo (SHA-256 de los pesos), versión y huella del evaluador, digest de la imagen Docker, versión de DSH, versión del núcleo (commit) y semillas. Con ese manifiesto, otra persona debe poder repetir la corrida o saber exactamente por qué no puede.

## 8. Informe de campaña

Un archivo legible por persona (Markdown o HTML) generado desde ledger, observaciones y eventos:

1. Resumen: qué se buscaba, resultado, perfil activo antes y después.
2. Manifiesto de corrida.
3. Tabla de rondas: candidatos, decisión, motivos.
4. Por candidato aceptado: diff, efecto esperado frente a medido, deltas, costo.
5. Costos: tokens por papel, duración, evaluaciones con costo incompleto.
6. Seguridad: denegaciones e intentos bloqueados.
7. Limitaciones: qué no se pudo medir.
8. Destinos de exportación activos, si los hubo.

## 9. Registros de diagnóstico

Aparte de los eventos, los adaptadores pueden escribir registros para depurar:

- Estructurados (JSON por línea), con nivel, componente e identificadores de campaña y evaluación.
- Sin contenido de tareas ni de modelos.
- La salida de error de un runtime se guarda acotada (ya se hace: cola de 4 KB) y solo en la raíz del evaluador.

## 10. Criterios de aceptación de esta área

- [ ] Una campaña con dobles de prueba produce un archivo de eventos que valida contra el esquema y del que se reconstruye la secuencia completa de §5.1 de [02](02-arquitectura.md).
- [ ] Desactivar o romper el sumidero no cambia ninguna decisión de la campaña (misma secuencia de entradas en el ledger).
- [ ] `explain(profileDigest)` devuelve el linaje completo para un perfil promovido.
- [ ] La prueba del canario no encuentra contenido reservado en eventos, trazas exportadas ni ledger.
- [ ] Con el exportador OpenTelemetry activo hacia un colector local, la traza muestra la jerarquía de §4 y los tokens por llamada al modelo.
- [ ] El informe de campaña se genera sin conexión y contiene las ocho secciones de §8.
- [ ] Con todos los exportadores apagados (valor por defecto) no se abre ninguna conexión de red.
