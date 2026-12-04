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

1. Con Node **24.22.1**, desde la raíz del fork, correr `node alaira/fase1.mjs validate`. En PowerShell también se puede usar `& .\.runtime\node-v24.22.1-win-x64\node.exe alaira/fase1.mjs validate`. Si el núcleo y el fork están en carpetas separadas, definir `ALAIRA_ROOT` con la ruta absoluta a la carpeta que contiene `alaira-core/` y `deepseek-harness/`.
2. Correr `node alaira/fase1.mjs run --probe` para comprobar el recorrido sin API. El lanzador usa DSH compilado cuando está disponible; desde un checkout de código fuente necesita `pnpm install --frozen-lockfile` en el fork. En Linux compila el componente nativo si falta (se necesitan los headers de Node y `cc`, o `musl-gcc` en musl). No cambia los permisos de DSH para esquivar fallos.
3. Con `OPENROUTER_API_KEY` definida en esa terminal, correr `node alaira/fase1.mjs run`. No poner la clave en el repositorio. Se ejecutan los **8 casos cortos de desarrollo** con `--phase execute`; el comprobante de lanzamiento sigue exigiendo 10 y es un paso distinto.
4. Revisar el JSON y el Markdown en `.runtime/eval/fase1/reports/`. El JSON de la corrida real incluye tarea, respuesta, tokens y costo; `report` puede regenerarlo sin llamar al modelo. El simulador usa una carpeta separada, `.runtime/eval/fase1-probe/`, y no cuenta como inferencia. Repetir el mismo comando para reanudar; si cambian los insumos o el binario, usar `--run-id ID` diferente.
5. Cuando haya respuesta real, copiar los informes, la configuración y el patch sin secretos a `evidencias/`, anotar los commits y hacer el commit local. No copiar sesiones.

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
