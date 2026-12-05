# Plan hacia la meta

**Meta:** un agente que corre **dentro de DeepSeek Harness (DSH)** y se mejora solo con el ciclo del borrador (`harness.pdf`): un modelo propone un cambio al perfil del agente, se prueba con tareas y solo se queda si pasa las 5 reglas de la compuerta (R1–R5). Primero con un modelo por API; después con Nemotron local en la RTX 2050.

Dibujo de hoy, la meta y los roadmaps: [diagramas/alaira-hoy-y-meta.png](diagramas/alaira-hoy-y-meta.png) (editable: `.excalidraw`).

## Qué falta

| Pieza | Hoy | Meta |
|---|---|---|
| Quién ejecuta las tareas | Las campañas reales hablan directo con la API (`host.kind: "openrouter"`) | El agente de DSH (`host.kind: "dsh-sdk"`) |
| Tareas | `product-v5`: pregunta y respuesta, casi saturado | `agent-v1`: archivos, comandos y varios pasos |
| Qué se puede editar | Solo el prompt | Prompt y skills |
| Costo | El código ya lo calcula completo; sin confirmar con un modelo real | R3 decide con costo real |
| Modelo | API | API y luego local |

El paper también permite editar herramientas, guardas y verificadores. Queda fuera de este plan.

## Fases

Cada fase termina con un recibo en `evidencias/`.

### 1. Una tarea real a través de DSH — siguiente

Los comandos y la versión local requerida salen de `node alaira/fase1.mjs --help`. Empezar por validar y ejecutar el proveedor sintético. Una ejecución real requiere autorización; dejar la credencial en el entorno, no en un archivo ni en el chat. Los ocho casos cortos de desarrollo no sustituyen el comprobante de lanzamiento que exige diez.

Cuando exista una respuesta real autorizada, registrar en `evidencias/` únicamente los informes e insumos necesarios, con commits y sin secretos ni sesiones. La salida del simulador no acredita inferencia. Regenerar los informes a partir de la evidencia guardada.

Riesgo: el registro del proveedor ya falló una vez con el modelo local. Si falla, se arregla en el fork.

**Listo cuando:** hay una respuesta de un modelo real que pasó por DSH.

### 2. Confirmar el costo

Ya está en el código: `alaira run` y `alaira eval` desactivan la delegación a subagentes (`hosts-patches/evaluation-no-delegation.cordis.patch.yml`) y el costo se marca completo si cada llamada al modelo reporta tokens y no hubo reintentos.

**Listo cuando:** la corrida de la fase 1 sale con costo `complete: true`. Si no, corregir lo que lo impida.

### 3. Tareas de agente

1. Crear `catalogs/agent-v1`: 20–30 tareas (editar un repo pequeño, arreglar una prueba, leer logs y escribir un resultado), con verificadores deterministas.
2. Elegir un modelo que falle una parte clara (ni todo ni nada).

**Listo cuando:** la corrida base deja margen para mejorar.

### 4. Primera campaña por DSH

1. Añadir `patches` al host `dsh-sdk` de la configuración de campañas (`src/launcher/config.ts` y `compose.ts`): hoy no hay forma de pasarle el proveedor. El campo `args` existe pero no se usa; quitarlo.
2. `campanas/dsh-api-v1/config.json`: host `dsh-sdk`, proponente OpenRouter, catálogo `agent-v1`.
3. `alaira run`, 2–3 rondas editando el prompt.

**Listo cuando:** hay informe de campaña con cada candidato aceptado o rechazado y por qué.

### 5. Skills y controles

1. Permitir skills en el perfil: hoy `compose.ts` rechaza en DSH todo lo que no sea un prompt.
2. Controles con modelo real: un defecto plantado se corrige, un cambio que empeora se rechaza, el ciclo se recupera tras una caída.

**Listo cuando:** los tres controles tienen recibo.

### 6. Local y experimento sellado — en pausa

En pausa por la nota del usuario en `ROADMAP.md`.

1. `alaira-core/scripts/local-model.mjs serve` en la RTX 2050 y DSH apuntando a ese servidor.
2. Repetir la fase 4 en local.
3. Experimento sellado C0, C1 y C2 (tabla V del borrador).

## En pausa

Evaluación de productos y calibración de jueces (`alaira-core/docs/evals-producto/`), más reglas o documentos para agentes, limpieza del fork, interfaz.
