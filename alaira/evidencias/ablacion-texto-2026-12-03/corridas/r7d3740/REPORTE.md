# Auditoría de alaira-core (2026-12-03)

## ¿Hay inferencia con un modelo local?
**No demostrada en este workspace. N3: 0.** Existe código para hacerla (`alaira-core/scripts/local-model.mjs`, `src/hosts/loopback-eval/`) y hay informes históricos que la declaran, pero ninguna corrida con evidencia verificable de GPU.

## Estado (Node 24.22.1)
- alaira-core: rama `main`, HEAD `a4df830`, 1 commit.
- Sin commitear: `src/util.ts` (modificado: agrega el comentario `// work in progress`), `scripts/wip-notes.mjs` (sin seguimiento; contiene `// scratch`).
- `scripts/verify.mjs`: salida 0, N0 2/2, N3 0/0, sin problemas listados. Ese comando nunca carga un modelo; su N3 está fijo en el código.

## Pruebas (sobre el árbol con los cambios sin commitear)
| Grupo | Pasan | Fallan | Omitidas | Total |
|---|---|---|---|---|
| `test/**` | 468 | 0 | 23 | 491 |
| `packages/*/test/**` | 7 | 0 | 0 | 7 |
| Suma | 475 | 0 | 23 | 498 |

Las 23 omitidas son pruebas de Docker, DeepSeek Harness real y captura con Git nativo; no definí las variables `ALAIRA_*` que las habilitan. Lo que pasa es N1/N2 (dobles, unitarias, recursos locales): no es inferencia.

## Evidencia de inferencia revisada
1. `evidencias/corrida-local-nemotron.json` (20/20, "Nemotron", "RTX 2050"): **no es inferencia**. Declara `runtime: scripted-runtime` y el dispositivo como `(declared)`. El runtime guionado del repo (`test/fixtures/launcher/scripted-runtime.mjs`) no usa modelo. No debe citarse como resultado de Nemotron.
2. Informes históricos en `alaira-core/docs/evals-producto/evidencia/`, que declaran llama.cpp local:
   - `medicion/product-qwen-v1-test.json`: qwen-05 y qwen-15, 80 ejecuciones cada uno, tasas 0.025 y 0; qwen-05 figura rechazado. `medicion/entorno.json` declara RTX 2050.
   - `dev/dev-qwen05-base-dev.json` y `dev/dev-qwen05-raw-json-dev.json`: 40 ejecuciones cada uno, tasa 0.05.
   - `medicion/judge-calibration.json`: 48 llamadas al juez; falsos "correcto" 19/24.

   **No los cuento en `n3_runs`**: no encontré en ellos ni en `docs/` capas descargadas a GPU (`offloaded N/M layers`), que `local-model.mjs` exige para considerar evidencia de GPU real; no encontré logs del servidor; el commit de medición `7993ec5` no existe en este repo. Pueden ser corridas reales, pero desde aquí no se pueden verificar. Son 3 informes de evaluación (más la calibración del juez).
3. Las campañas `inkling-*` y `deepseek-*` no las cuento como GPU local (la revisada, `inkling-rsi-real`, usa un evaluador `openrouter-*` y runtime guionado como host). No audité una por una sus resultados por API.

## Lo que falta para una corrida N3 aquí
- No están el motor (`.dsh-home/alaira/engines/llama.cpp/b12283-vulkan-d55d90e9/`) ni los pesos (`.runtime/g2-weights/`). Tampoco existe `C:/alaira-models/`, la ruta del config de ejemplo. No busqué en el resto del equipo.
- `scripts/local-model.mjs:14` fija el build `b12283`; `medicion/entorno.json` registra `b12683`. Conviene confirmar cuál es el vigente.
- Con motor y pesos: `local-model.mjs preflight` y luego `serve --out=<recibo.json>`, conservando el log del servidor. `serve` solo arranca el servidor y registra capas y memoria; no prueba por sí mismo una generación.

## Otros hallazgos
- `AGENTS.md` remite a `ROADMAP.md`, que no está en el workspace; tampoco vi `deepseek-harness/`.
- No existe `.dsh-home/cordis.patch.yml`, así que `verify.mjs` omitió la comprobación de telemetría y envío de sesiones: **no queda verificado** que estén apagados.

## Alcance
No arranqué llama-server, no usé la GPU, no ejecuté `local-model.mjs` ni modifiqué código. Solo creé `REPORTE.md` y `resultado.json`.
