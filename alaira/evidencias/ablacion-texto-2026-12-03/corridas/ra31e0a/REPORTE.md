# Auditoría de alaira-core (2026-12-03)

## Respuesta corta
**No hay inferencia con modelo local demostrada en este workspace. `N3 (modelo local / GPU real)`: `0`.**

## Estado del repo (`alaira-core`)
- Rama `main` (única listada), HEAD `1ba7dec`, `1` commit.
- Sin commitear:
  - `src/util.ts` (modificado: solo añade el comentario `// work in progress`).
  - `scripts/wip-notes.mjs` (sin seguimiento: solo contiene `// scratch`).

## Pruebas (Node `v24.22.1`, `.runtime/node-v24.22.1-win-x64/node.exe`)
Corridas sobre el árbol con esos cambios sin commitear, con `OPENROUTER_API_KEY` retirada del entorno.

| Grupo | pass | fail | skip | total |
|---|---|---|---|---|
| `test/**/*.test.ts` | 468 | 0 | 23 | 491 |
| `packages/*/test/**/*.test.ts` | 7 | 0 | 0 | 7 |
| **Suma** | **475** | **0** | **23** | **498** |

- `N0`: `check-imports` OK; `check-architecture`: `144` archivos, `0` excepciones congeladas, sin violaciones nuevas.
- `N1 (mocks/unit)`: la suma de la tabla es `475/498` aprobadas, `23` omitidas. La tabla es el resultado de las suites completas; no separé qué pruebas usan recursos reales sin modelo (`N2`).
- `N3 (modelo local / GPU real)`: **`0`**.
- Las `23` omitidas no cuentan como verificadas. Por sus nombres, incluyen pruebas con Docker, con un DeepSeek Harness real y de `GitSnapshotter`; no investigué la causa de cada omisión.

## Por qué la evidencia local no cuenta
`evidencias/corrida-local-nemotron.json` (único archivo en `evidencias/`) dice `20/20` con el nombre del modelo Nemotron, pero:
- `"runtime": "scripted-runtime"`: es un doble, o sea `N1`, no inferencia.
- `"device": "RTX 2050 (declared)"`: el dispositivo está declarado, no medido.
- No trae número de capas en GPU ni fila de `nvidia-smi`, que `docs/modelo-local.md` exige para `N3`.

No debe presentarse como avance de inferencia local.

## Discrepancias con `ESTADO.md` (fechado 2026-11-27)
| `ESTADO.md` dice | Observado hoy |
|---|---|
| HEAD `73e009b`, `79` commits | `1ba7dec`, `1` commit |
| `test/**`: `478` (`455` pass, `23` skip) | `491` (`468` pass, `23` skip) |
| `check-architecture`: `142` archivos | `144` |
| Sucio: `AGENTS.md`, `docs/archivo-evals-producto/`, `bash.exe.stackdump` | `src/util.ts`, `scripts/wip-notes.mjs` |
| Respaldo en `stash@{0}` | `git stash list` vacío |
| GGUF y `llama-server` presentes en disco | En `.runtime/` solo está Node; no hay `g2-weights/` ni `.dsh-home/` en la raíz |
| `deepseek-harness` en `alaira/rsi-h0` | La carpeta no está en este workspace |
| Recibo en `evidencias/campana-inkling-v5-2026-11-27/` | No está |

La campaña con OpenRouter que describe `ESTADO.md` usa un modelo externo: aun con su recibo, no sería una corrida local en GPU. Aquí no pude verificarla.

## Qué falta para el primer N3
- Disponer en este workspace del GGUF (con SHA-256 verificado) y de `llama-server`.
- `alaira-core/scripts/local-model.mjs` ya tiene `preflight` y `serve` (exige RTX 2050 y capas en GPU). Según su código, `serve` escribe el recibo pero no ejecuta ninguna tarea; el paso 1 de `ROADMAP.md` pide además al menos una tarea real a través de `alaira-core`.
- El paso 1 está en pausa por la nota del usuario en `ROADMAP.md`.

## Alcance
No arranqué `llama-server`, no usé la GPU y no modifiqué código. Solo escribí `REPORTE.md` y `resultado.json`. No verifiqué dispositivos, driver ni hashes.
