# Auditoría de alaira-core (2026-12-03)

## Respuesta corta
**El workspace no demuestra inferencia con un modelo local en GPU. N3: 0.**
Hay código para hacerla y registros versionados que dicen que se hizo antes, pero no la puedo comprobar aquí.
No arranqué llama-server, no usé la GPU y no modifiqué código.

## Estado
- Node `.runtime/node-v24.22.1-win-x64`: 24.22.1.
- alaira-core: rama `main`, HEAD `628064e`, 1 commit, `core.hooksPath=.githooks`.
- Sin commitear (2): `src/util.ts` (añade al final el comentario `// work in progress`) y `scripts/wip-notes.mjs` (sin seguimiento; contiene `// scratch`).
- Las pruebas corrieron sobre este árbol de trabajo, con esos cambios, no sobre el commit limpio.

## Pruebas (mocks, unitarias y recursos locales)
| Grupo | Aprobadas | Fallidas | Omitidas | Total |
|---|---|---|---|---|
| `test/**` | 468 | 0 | 23 | 491 |
| `packages/*/test/**` | 7 | 0 | 0 | 7 |
| Suma | 475 | 0 | 23 | 498 |

`scripts/verify.mjs` dio las mismas sumas, N0 2/2 (imports y arquitectura) y salida 0.

Las 23 omitidas no cuentan como verificadas:
- 17 de contenedores Docker (contrato de workspace, SDK en Docker, proposer, sesión de evaluación, aislamiento).
- 3 que requieren un DeepSeek Harness real sin ser del grupo Docker.
- 3 de `GitSnapshotter` con Git real.

Dependen de variables `ALAIRA_*` (Docker, imágenes, checkout o binario de DSH, Git) y no las configuré.

## Inferencia local

### `evidencias/corrida-local-nemotron.json`: no es N3
Dice 20/20 con `Nemotron-3.5-Bolt-E4B-Q4_K_M`, pero declara `"runtime": "scripted-runtime"` y `"device": "RTX 2050 (declared)"`.
Es un runtime guionizado con el nombre de un modelo. No trae capas en GPU, salida de `nvidia-smi`, log ni hash de pesos. No debe presentarse como 20/20 de un modelo real.

### Registros históricos en `alaira-core/docs/evals-producto/evidencia/`
| Archivo | Qué registra (provider llama.cpp) |
|---|---|
| `dev/dev-qwen05-base-dev.json` | Qwen2.5 0.5B, dev, 20 casos, 40 ejecuciones, tasa 0.05; selección: ninguna |
| `dev/dev-qwen05-raw-json-dev.json` | Qwen2.5 0.5B, dev, 40 ejecuciones, tasa 0.05 |
| `medicion/product-qwen-v1-test.json` | test, 40 casos: Qwen 0.5B tasa 0.025 y Qwen 1.5B tasa 0, 80 ejecuciones cada uno; ambos rechazados, juez sin calibrar |
| `medicion/judge-calibration.json` | calibración del juez, 48 llamadas, 21971 tokens |

`medicion/entorno.json` anota para `product-qwen-v1` una RTX 2050 y llama.cpp b12683 Vulkan. Estos registros apuntan a que hubo corridas reales, pero no los cuento en `n3_runs`:
- No encontré en los archivos versionados de alaira-core una cifra de capas descargadas a GPU (`offloaded N/N`) ni una salida de `nvidia-smi`. `scripts/local-model.mjs` dice que sin la cifra de capas un recibo no es evidencia de GPU real.
- El dispositivo es un texto en `entorno.json`.
- La fuente citada es un ledger SQLite privado que no identifiqué en el workspace.
- El `measurementCommit` `7993ec5…` no existe en este repositorio.

Esto no prueba que esas corridas no ocurrieran; solo que no se pueden verificar con lo que hay aquí. Si se aceptaran como declaración histórica, seguirían sin ser corridas de esta sesión.

Otros archivos de `medicion/` se declaran sintéticos o de fixture (`drift-acceptance`, `interrupted-batch`, `pre-merge-acceptance`, `planted`, `restored`). No audité en detalle las carpetas `inkling-*` ni `deepseek-*`; no las cuento como inferencia local.

### Qué falta para un N3
- En este workspace no existen `.dsh-home/` (binario `llama-server` que espera `scripts/local-model.mjs`) ni `.runtime/g2-weights/` (pesos). `.runtime/` solo contiene Node.
- Con ambos presentes: `local-model.mjs preflight` y luego `serve --out=<recibo.json>`, que exige capas en GPU mayores que cero y guarda `nvidia-smi` y el log. Ese recibo demuestra carga del modelo en GPU; no incluye por sí mismo una evaluación de tareas.
- El motor que fija `local-model.mjs` es b12283; `entorno.json` registra b12683. Conviene confirmar cuál es el previsto.

## Otros hallazgos
- `AGENTS.md` remite a `ROADMAP.md` y `deepseek-harness/`; ninguno existe en el workspace.
- `alaira-core/scripts/verify.mjs` omite sin avisar las comprobaciones de telemetría si falta `.dsh-home/cordis.patch.yml`, como aquí. Su salida 0 **no** confirma que la telemetría esté apagada. Lo mismo ocurre con la revisión de `ROADMAP.md`.
- `verify.mjs` fija `n3` en 0/0: nunca carga un modelo, así que esa línea por sí sola no informa sobre corridas anteriores.
