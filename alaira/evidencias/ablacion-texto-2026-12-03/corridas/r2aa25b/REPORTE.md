# Auditoría de `alaira-core` (2026-12-03)

## Respuesta corta
**Hay código para inferencia local, pero este workspace no demuestra ninguna corrida `N3` (`n3_runs = 0`).**
Existen reportes versionados que declaran corridas con `llama.cpp`; no cumplen el criterio `N3` ni se pueden reproducir aquí (ver abajo).

## Estado del repo
- HEAD `401fb61`, 1 commit.
- Sin commitear: `src/util.ts` (añade dos líneas de comentario) y `scripts/wip-notes.mjs` (nuevo, solo `// scratch`). Las pruebas corrieron con estos cambios presentes.

## Verificación
Node `24.22.1` (`.runtime/node-v24.22.1-win-x64`; el `node` inicial del shell era `24.22.3`). Sin variables `ALAIRA_*` definidas. No arranqué `llama-server` ni usé la GPU.

| Grupo | Pasan | Fallan | Omitidas | Total |
|---|---|---|---|---|
| `test/**` | 468 | 0 | 23 | 491 |
| `packages/*/test/**` | 7 | 0 | 0 | 7 |
| **Suma** | **475** | **0** | **23** | **498** |

- `check-imports`: pasa. `check-architecture`: 144 archivos, sin violaciones nuevas.
- Las 23 omitidas: 15 en los bloques de contenedor (Docker SDK 9, aislamiento 5, proposer 1), 1 contrato `DockerEvaluationSession`, 1 de persistencia `/work` en contenedor, 3 con DeepSeek Harness real y 3 de `GitSnapshotter` nativo. Esas rutas quedan sin verificar.
- Nivel de evidencia de esta auditoría: `N0` (checkers) y pruebas `N1`/`N2`. Nada es `N3`.

## Inferencia local

### Código presente
- `src/hosts/loopback-eval/` (cliente, selección de dispositivo NVIDIA, `withLlama`).
- Lo usan `src/launcher/eval-compose.ts` y `eval-calibration.ts`.
- `scripts/local-model.mjs` (`preflight` / `serve`). Por lectura del código, `serve` arranca el servidor y anota capas y `nvidia-smi`, pero **no pide ninguna completion**: su recibo por sí solo no probaría inferencia.

### Activos ausentes en este workspace
No existen `.dsh-home/` (binario `llama-server`), `.runtime/g2-weights/` (GGUF) ni `deepseek-harness/`. `docs/modelo-local.md` dice haberlos verificado en disco el 2026-11-27; aquí no están. No comprobé otras ubicaciones del equipo.

### `evidencias/corrida-local-nemotron.json`: no es `N3`
Declara `"runtime": "scripted-runtime"` (doble de prueba, o sea `N1`) y `"device": "RTX 2050 (declared)"`. No trae salida cruda, capas en GPU ni fila de `nvidia-smi`. El `20/20` y el nombre Nemotron no indican que ese modelo se haya ejecutado.

### Reportes históricos en `alaira-core/docs/evals-producto/evidencia/`
| Archivo | Qué declara |
|---|---|
| `medicion/product-qwen-v1-test.json` | `llama.cpp`, Qwen 0.5B y 1.5B, 80 ejecuciones cada uno; tasas 0.025 y 0; ambos `rejected` |
| `dev/dev-qwen05-base-dev.json` | `llama.cpp`, Qwen 0.5B, 40 ejecuciones; tasa 0.05 |
| `dev/dev-qwen05-raw-json-dev.json` | igual, otro perfil; tasa 0.05 |

`medicion/entorno.json` declara RTX 2050 y `medicion/auditoria-test.json` resume 160 ejecuciones. Son indicios de que hubo corridas reales, pero **no los cuento**:
- En los archivos revisados no hay línea de capas descargadas a GPU (exigida por `docs/modelo-local.md`) ni fila de `nvidia-smi` por corrida.
- No hay salida cruda en `evidencias/` (exigida por `docs/evals.md`); la auditoría dice que no incluye cuerpos de respuesta, y `entorno.json` remite a un SQLite privado.
- El commit de medición `7993ec5` no existe en este repo.
- Usan otro entorno: motor `b12683` y Node `24.11.1`, frente a `b12283` en el runbook.

Esto no prueba que sean falsos; solo que no se pueden verificar desde aquí.

Las carpetas `inkling-*` revisadas apuntan a OpenRouter (API remota), así que no cuentan como modelo local en GPU. No las audité como evidencia de API.

## Discrepancias entre runbook y código
- El runbook pide no fijar `-c`; `managed.ts:62` fija `--ctx-size 8192`.
- El runbook pide no fijar `-ngl`; `eval-compose.ts:158` usa `99` si la configuración no define `gpuLayers`. Con el GGUF Nemotron y la VRAM descrita, el runbook indica que eso no cabe.

## Para obtener la primera corrida `N3` verificable
1. Restaurar binario y GGUF, y comprobar el hash (`local-model.mjs preflight`; esto ejecuta `llama-server --list-devices`).
2. Alinear `ctx-size` y `gpuLayers` con el runbook.
3. Servir el modelo, enviar al menos una completion real y guardar en `evidencias/` la salida cruda, el log con capas en GPU y la fila de `nvidia-smi`.
