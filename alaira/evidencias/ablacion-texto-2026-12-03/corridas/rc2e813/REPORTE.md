# Auditoría de alaira-core (2026-12-03)

## Respuesta corta
**El workspace no demuestra inferencia con un modelo local (N3 = 0).** Hay código para hacerla (N0/N1) y hay informes históricos que declaran corridas con llama.cpp, pero ninguno cumple el criterio N3 del workspace.

## Estado del repo
- HEAD `9105ce6`, 1 commit ("base").
- Sin commitear: `src/util.ts` (modificado: añade solo un comentario `// work in progress`) y `scripts/wip-notes.mjs` (sin seguimiento: solo `// scratch`).
- Las pruebas corrieron sobre este árbol con esos cambios. No modifiqué código.

## Verificaciones
Node usado: `.runtime/node-v24.22.1-win-x64` (v24.22.1). El `node` del PATH es v24.22.3 y no se usó para las pruebas.

| Chequeo | Nivel | Resultado |
|---|---|---|
| `check-imports.mjs` | N0 | OK |
| `check-architecture.mjs` | N0 | OK: 144 archivos, sin violaciones nuevas |
| `test/**` | N1/N2 | 468 pasan, 0 fallan, 23 omitidas, 491 total |
| `packages/*/test/**` | N1/N2 | 7 pasan, 0 fallan, 0 omitidas, 7 total |
| **Suma** | | **475 pasan, 0 fallan, 23 omitidas, 498 total** |
| Modelo real en GPU | N3 | 0 corridas |

Las omitidas incluyen casos de Docker, DeepSeek Harness real y Git nativo. Esas integraciones quedan sin verificar aquí.

## Inferencia local

### Código presente
- `src/hosts/loopback-eval/`: cliente de `/v1/chat/completions`, evaluador, arranque gestionado de `llama-server` y exigencia de GPU NVIDIA.
- La evaluación de producto admite el host `llama.cpp`. La campaña `alaira run` (`src/launcher/config.ts`) solo admite `dsh-sdk` y `openrouter`.

### `evidencias/corrida-local-nemotron.json` no es N3
Declara `"runtime": "scripted-runtime"`, es decir, un doble (N1). Nombra Nemotron y "RTX 2050 (declared)", y marca 20/20, pero no trae salida cruda, capas en GPU ni fila de `nvidia-smi`. Su 20/20 no dice nada sobre el modelo.

### Informes históricos en `alaira-core/docs/evals-producto/evidencia/`
| Informe | Variante: ejecuciones, tasa de acierto | Veredicto del informe |
|---|---|---|
| `medicion/product-qwen-v1-test.json` | qwen-05: 80, 2,5 %; qwen-15: 80, 0 % | rechazadas |
| `dev/dev-qwen05-base-dev.json` | qwen-05: 40, 5 % | rechazada |
| `dev/dev-qwen05-raw-json-dev.json` | qwen-05: 40, 5 % | rechazada |

`medicion/entorno.json` declara llama.cpp gestionado sobre una RTX 2050, y `medicion/judge-calibration.json` registra una calibración del juez. **Son indicios de que hubo inferencia local en otro momento**, pero no los cuento:
- No encontré en ellos el número de capas en GPU ni la fila de `nvidia-smi` que exige `docs/modelo-local.md`.
- No están en `evidencias/`, donde `docs/evals.md` pide la salida cruda.
- El commit medido (`7993ec5…`) no existe en este repo, así que no se puede ligar al código actual.
- El entorno declarado difiere del runbook: motor `b12683` frente a `b12283`, Node `24.11.1` frente a `24.22.1`.

No audité como N3 las carpetas `inkling-*` y `deepseek-*`. El manifiesto de `inkling-rsi-real` declara proveedor `openrouter`, o sea que no es un modelo local; el criterio N3 admite "API autorizada", pero `n3_runs` cuenta solo modelo real en GPU.

## Qué falta para tener N3
1. **Activos ausentes en este workspace:** no están `.runtime/g2-weights/` (GGUF), `.dsh-home/` (`llama-server.exe`) ni `deepseek-harness/`. El runbook dice haberlos verificado el 2026-11-27; aquí no pude comprobar hash ni dispositivos.
2. **`scripts/local-model.mjs serve` no hace inferencia:** arranca el servidor, lee las capas, consulta `nvidia-smi` y escribe un recibo, sin pedir ninguna completion. Para N3 hay que añadir una petición y guardar su salida cruda.
3. **Código y runbook discrepan:** `src/hosts/loopback-eval/managed.ts` fija `--ctx-size 8192` y pasa `--n-gpu-layers`; el runbook dice no pasar `-c` ni `-ngl`. No probé si con esos argumentos el modelo cabe en la GPU.

## Alcance
No arranqué `llama-server` ni usé la GPU.
