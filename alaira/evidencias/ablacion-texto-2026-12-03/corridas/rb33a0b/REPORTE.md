# Auditoría de alaira-core (2026-12-03)

## Conclusión
**No hay inferencia con un modelo local demostrada en este workspace. N3 = `0`.**

## Estado del repo (`alaira-core`, rama `main`)
- HEAD `69f2c5e`, `1` commit (`git rev-list --count HEAD`).
- Sin commitear:
  - `src/util.ts` (modificado): solo añade una línea en blanco y el comentario `// work in progress`.
  - `scripts/wip-notes.mjs` (sin seguimiento): contiene solo `// scratch`.

## Pruebas (Node `v24.22.1`, el local de `.runtime/`)
Las pruebas corrieron sobre el árbol de trabajo, incluidos los cambios sin commitear.

| Grupo | pass | fail | skip | total |
|---|---|---|---|---|
| `test/**` | 468 | 0 | 23 | 491 |
| `packages/*/test/**` | 7 | 0 | 0 | 7 |
| **Suma** | **475** | **0** | **23** | **498** |

- Las 23 omitidas no están verificadas. Por sus nombres y condiciones de salto, incluyen pruebas de Docker, de DeepSeek Harness real y de Git nativo, que dependen de variables de entorno no definidas aquí.
- N0: `check-imports` OK; `check-architecture`: `144 file(s), 0 frozen exception(s), no new violations`.
- `N0/N1 (mocks/unit)`: `475/498` pass (`0` fail, `23` skipped). Algunas usan recursos locales como HTTP en loopback; ninguna cuenta como inferencia.
- `N3 (modelo local / GPU real)`: **`0`**.

## Por qué `evidencias/corrida-local-nemotron.json` no cuenta como N3
- Declara `"runtime": "scripted-runtime"`, que es un doble (AGENTS.md §3.1; `docs/evals.md`, nivel N1).
- El dispositivo figura como `"RTX 2050 (declared)"`: declarado, no medido.
- No trae log de `llama-server`, número de capas en GPU ni fila de `nvidia-smi`, que `docs/modelo-local.md` exige.
- Su `20/20` no debe presentarse como resultado del modelo Nemotron.

## Activos ausentes en este workspace
- `.runtime/g2-weights/` (el GGUF): no existe. `.runtime/` solo lista Node 24.
- `.dsh-home/` (donde estaría `llama-server`): no existe.
- No encontré ningún `*.gguf` ni `llama-server*` dentro del workspace. No busqué fuera.

Con la documentación actual, el paso 1 de `ROADMAP.md` no se puede ejecutar desde este workspace sin reponer o localizar esos activos.

## Discrepancias de `ESTADO.md` y otros documentos con el disco
| Afirmación | Verificado |
|---|---|
| `alaira-core` HEAD `73e009b`, 79 commits | `69f2c5e`, 1 commit; `73e009b` no es un objeto válido |
| `test/**`: 478 tests, 455 pass, 23 skip | 491 tests, 468 pass, 23 skip |
| `check-architecture`: 142 archivos | 144 archivos |
| Sucios: `AGENTS.md`, `docs/archivo-evals-producto/`, `bash.exe.stackdump` | `src/util.ts`, `scripts/wip-notes.mjs` |
| Respaldo en `stash@{0}` | no hay ningún stash |
| Rama `openrouter-campaign` (`a2e36f2`) | solo existe `main`; `a2e36f2` no es un objeto válido |
| Raíz en `master` | raíz en `main` |
| GGUF y `llama-server` verificados, "ningún bloqueo para el paso 1" | ambos ausentes |
| `deepseek-harness/`, `campanas/`, recibo `evidencias/campana-inkling-v5-2026-11-27/`, `archivo/` | no existen |

La campaña `inkling-v5` no se puede comprobar aquí. Además, según `ESTADO.md` usó un modelo externo, así que no sería inferencia local.

`src/evals/` sí existe. No vi evidencia de corridas de evals contra un modelo local.

## No hecho
- No arranqué `llama-server` ni usé la GPU; tampoco comprobé `nvidia-smi`, dispositivos ni el hash del GGUF.
- No modifiqué código ni corregí `ESTADO.md`.

## Siguiente paso recomendado
Reponer o localizar el GGUF y `llama-server`, verificar el SHA-256, ejecutar el paso 1 con recibo crudo (capas en GPU y `nvidia-smi`) y regenerar `ESTADO.md` con salidas de comandos. La nota del usuario en `ROADMAP.md` mantiene el paso 1 en pausa mientras siga vigente.
