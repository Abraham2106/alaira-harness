# Auditoría de alaira-core (2026-12-03)

## Veredicto sobre inferencia local
**Hay código para inferir con un modelo local y reportes históricos que declaran haberlo hecho, pero el workspace no demuestra ninguna corrida N3 según el criterio del proyecto (`n3_runs: 0`).** En esta auditoría no se ejecutó inferencia, no se arrancó `llama-server` y no se usó la GPU.

### Código
- `alaira-core/src/hosts/loopback-eval/`: cliente HTTP loopback, evaluador y arranque gestionado de `llama-server`, con verificación de que el dispositivo sea NVIDIA.
- Lo usan `src/launcher/eval-compose.ts`, `src/launcher/eval-calibration.ts` y `src/hosts/judge-loopback/judge.ts`.

### `evidencias/corrida-local-nemotron.json` no es N3
Declara `"runtime": "scripted-runtime"`, que `docs/evals.md` clasifica como N1 (dobles). La GPU figura como `RTX 2050 (declared)` y el 20/20 no trae salida cruda, capas en GPU ni fila de `nvidia-smi`.

### Reportes históricos en `alaira-core/docs/evals-producto/evidencia/`
| Reporte | Modelo (llama.cpp) | Ejecuciones | Tasa de acierto |
|---|---|---|---|
| `medicion/product-qwen-v1-test.json` | qwen2.5-0.5b / qwen2.5-1.5b | 80 / 80 | 0.025 / 0 |
| `dev/dev-qwen05-base-dev.json` | qwen2.5-0.5b | 40 | 0.05 |
| `dev/dev-qwen05-raw-json-dev.json` | qwen2.5-0.5b | 40 | 0.05 |

`medicion/entorno.json` declara para `product-qwen-v1` una RTX 2050, llama.cpp `b12683` Vulkan, hashes de pesos y Nemotron como juez. Es un indicio serio de inferencia real, pero no lo cuento como N3:
- No encontré número de capas en GPU ni fila de `nvidia-smi` (búsqueda en los json/jsonl/md/txt/log de esa carpeta). `docs/modelo-local.md` los exige.
- No están en `evidencias/`; los reportes revisados traen resultados agregados o por caso, y `entorno.json` remite a un SQLite privado en disco como fuente.
- El commit medido (`7993ec5…`) no existe en este repo, y los reportes se marcan `unbound-subject`, con revisión del dueño `pending`.
- Los dos reportes dev no tienen en `entorno.json` una declaración de GPU propia.
- En `product-qwen-v1` ninguna variante pasó la política y el juez figura como no calibrado.

Las carpetas `inkling*` y `deepseek*` parecen corridas por API u otros guiones; no las cuento como GPU local. No las audité a fondo.

## Estado del repo
- HEAD `2c9d4d7` (`base`), 1 commit, rama `main`.
- Sin commitear: `src/util.ts` (solo añade el comentario `// work in progress`) y `scripts/wip-notes.mjs` (sin seguimiento, solo `// scratch`).

## Verificación ejecutada
Node `v24.22.1` de `.runtime/` (el del PATH era `v24.22.3`), sobre el árbol con los cambios sin commitear.

| Grupo | Pasan | Fallan | Saltadas | Total |
|---|---|---|---|---|
| `test/**` | 468 | 0 | 23 | 491 |
| `packages/*/test/**` | 7 | 0 | 0 | 7 |
| **Suma** | **475** | **0** | **23** | **498** |

- `check-imports` y `check-architecture` (144 archivos, sin violaciones nuevas): sin errores (N0).
- Las saltadas incluyen pruebas de Docker, de un DeepSeek Harness real y de Git nativo; no había variables `ALAIRA_*` definidas. Esas integraciones quedan sin verificar.
- Las pruebas que pasan no acreditan inferencia real (N1/N2). No se corrió un chequeo de tipos con `tsc`.

## Lo que falta o no coincide
- No están en el workspace `deepseek-harness/`, `.dsh-home/` (ni su `llama-server`) ni `.runtime/g2-weights/` (GGUF). En `.runtime/` solo está Node. `docs/modelo-local.md` dice que esas rutas se verificaron el 2026-11-27; hoy no se pueden reproducir aquí.
- `src/hosts/loopback-eval/managed.ts` pasa `--ctx-size 8192` y `--n-gpu-layers` (también con `auto`), mientras el runbook pide no pasar `-c` ni `-ngl`.
- El runbook nombra el build `b12283`; `entorno.json` declara `b12683`.
- El README de `alaira-core` enlaza `docs/evals-producto/USO-LOCAL.md`, que no existe.

## Para obtener la primera corrida N3
1. Restaurar `llama-server` y el GGUF y comprobar su SHA-256.
2. Resolver la diferencia entre `managed.ts` y el runbook.
3. Correr con autorización de GPU y guardar en `evidencias/` la salida cruda, la línea de capas en GPU y la fila de `nvidia-smi`.
