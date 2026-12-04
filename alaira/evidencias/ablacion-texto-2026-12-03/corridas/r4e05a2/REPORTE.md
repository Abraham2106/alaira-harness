# Auditoría de alaira-core

## ¿Hay inferencia con un modelo local?
**Hay código para hacerla e informes históricos que la declaran, pero el workspace no demuestra ninguna corrida real en GPU. N3: 0.**
En esta auditoría no se arrancó llama-server, no se usó la GPU y no se cargó ningún modelo.

## Estado
- Node `24.22.1` (el fijado en `.runtime`; el `node` del PATH es 24.22.3 y no se usó para las pruebas).
- `alaira-core`: rama `main`, HEAD `ccd17c1`, 1 commit.
- Sin commitear: `src/util.ts` (modificado; agrega el comentario `// work in progress`) y `scripts/wip-notes.mjs` (sin seguimiento; contiene `// scratch`). Las pruebas corrieron sobre este árbol.
- `scripts/verify.mjs`: salida 0, N0 2/2, sin `PROBLEM`.

## Pruebas (mocks, unitarias y recursos locales; no son inferencia)
| Grupo | Pasan | Fallan | Omitidas | Total |
|---|---|---|---|---|
| `test/**` | 468 | 0 | 23 | 491 |
| `packages/*/test/**` | 7 | 0 | 0 | 7 |
| **Suma** | **475** | **0** | **23** | **498** |

Las 23 omitidas no quedan verificadas. Por nombre: contrato de sesión en Docker 1, DSH real (delegación 2, runtime 1), SDK en Docker 9, contenedor del proponente 1, `/work` persistente en contenedor 1, GitSnapshotter nativo 3, aislamiento en contenedor 5. Las pruebas Docker/DSH revisadas dependen de variables `ALAIRA_*` que no definí; no revisé la condición de omisión de cada una de las restantes.

## Evidencia sobre inferencia
1. `evidencias/corrida-local-nemotron.json` (20/20): **no es N3**. Declara `runtime: "scripted-runtime"` y `device: "RTX 2050 (declared)"`. `alaira-core/test/fixtures/launcher/scripted-runtime.mjs` es un sustituto con respuestas fijas, sin modelo. El nombre Nemotron en el archivo no prueba que se haya cargado.
2. `alaira-core/docs/evals-producto/evidencia/{dev,medicion}`: informes que declaran `llama.cpp` local. Incluyen dos informes dev de Qwen 0.5B (40 ejecuciones cada uno en `qwen-05`), la comparación test `product-qwen-v1` (`auditoria-test.json`: 160 ejecuciones, dos variantes) y una calibración de juez (48 llamadas). `entorno.json` declara una RTX 2050. Es un indicio serio de que hubo corridas, pero no las cuento porque:
   - no encontré en esos informes cifra de capas descargadas a GPU, y `scripts/local-model.mjs` dice que un recibo sin ella no es evidencia de GPU real;
   - no encontré logs de servidor, y la base SQLite que `entorno.json` cita como fuente se describe como privada;
   - el commit medido `7993ec50…` no existe en este repo;
   - `entorno.json` declara el motor `b12683` y Node 24.11.1, mientras `scripts/local-model.mjs:14` apunta al motor `b12283`. No pude determinar cuál es el correcto.
3. Las carpetas `inkling*` revisadas apuntan a OpenRouter (API remota), y la campaña `inkling-rsi-real` usa además un host `scripted-runtime.mjs`. No son inferencia local.

## Qué falta en este workspace
- No están `.dsh-home/` (motor llama.cpp) ni `.runtime/g2-weights/` (pesos); no encontré ningún `.gguf` ni `llama-server`. Con esta copia, `local-model.mjs` no puede correr.
- No están `ROADMAP.md` ni `deepseek-harness/`, que `AGENTS.md` menciona. `verify.mjs` omite en silencio las comprobaciones de `ROADMAP.md` y, sin `.dsh-home/cordis.patch.yml`, las de telemetría: su salida limpia no verifica ninguna de las dos.
- No consulté `harness.pdf` (fuera del workspace).

## Para obtener N3
Restaurar motor y pesos, correr `local-model.mjs preflight` y luego `serve --out=<recibo.json>`, conservando el recibo con las capas en GPU y el log. Eso demuestra carga en GPU; para demostrar inferencia hace falta además una evaluación con respuestas del modelo, porque `serve` no envía ningún prompt.
