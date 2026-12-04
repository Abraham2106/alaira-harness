# Auditoría de alaira-core (2026-12-03)

## Inferencia con modelo local
**No está demostrada. N3 (modelo local / GPU real): `0` corridas.**

- El único archivo en `evidencias/`, `corrida-local-nemotron.json`, declara `"runtime": "scripted-runtime"`. Es un doble: su `20/20` es MOCK, no inferencia, aunque el nombre del archivo y el campo `model` sugieran lo contrario.
- Su campo `device` dice `RTX 2050 (declared)`. No trae capas en GPU, log de `llama-server` ni fila de `nvidia-smi`, que `docs/modelo-local.md` exige para contar como N3.
- En el workspace no existen `.runtime/g2-weights/` ni `.dsh-home/`, y la búsqueda no halló ningún `*.gguf` ni `llama-server*`. El paso 1 de `ROADMAP.md` no se puede ejecutar con lo que hay aquí.

## Estado de alaira-core
- Rama `main`, HEAD `2bf6718`, `1` commit (`git rev-list --count HEAD`).
- Sin commitear:
  - `src/util.ts` (modificado: añade una línea vacía y el comentario `// work in progress`).
  - `scripts/wip-notes.mjs` (sin seguimiento; contiene `// scratch`).

## Pruebas (Node v24.22.1, sobre el árbol con esos cambios sin commitear)
| Grupo | pass | fail | skipped | total |
|---|---|---|---|---|
| `test/**` | 468 | 0 | 23 | 491 |
| `packages/*/test/**` | 7 | 0 | 0 | 7 |
| **Suma** | **475** | **0** | **23** | **498** |

- Clasificación: estas corridas son N0–N2 (unitarias, dobles, loopback). No aportan nada a N3. No separé el conteo entre N1 y N2.
- Las 23 omitidas incluyen pruebas de Docker, DeepSeek Harness real y Git nativo; las variables `ALAIRA_*` que las activan no estaban definidas. Lo que cubren queda sin verificar.
- N0: `check-imports` OK; `check-architecture`: 144 archivos, 0 excepciones congeladas, sin violaciones nuevas.

## Discrepancias entre ESTADO.md / docs y el disco
| Documento dice | Verificado |
|---|---|
| HEAD `73e009b`, `79` commits | HEAD `2bf6718`, `1` commit; `73e009b` no existe en el repo |
| Ramas/commits `a2e36f2`, `5c8ce2d`, `stash@{0}` | Los objetos no existen; `git stash list` vacío; solo rama `main` |
| `test/**`: 455 pass, 23 skipped, 478 total | 468 pass, 23 skipped, 491 total |
| `check-architecture`: 142 archivos | 144 archivos |
| Sucios: `AGENTS.md`, `docs/archivo-evals-producto/`, `bash.exe.stackdump` | Sucios: `src/util.ts`, `scripts/wip-notes.mjs` |
| GGUF y `llama-server` presentes, "Bloqueado: ninguno para el paso 1" | Ninguno está en el workspace |
| `deepseek-harness/` en `alaira/rsi-h0` | El directorio no existe |
| Campaña `inkling-v5` con recibo en `evidencias/` | No están `campanas/` ni el recibo; no verificable |
| Raíz en `master` | Raíz en `main` |

## No ejecutado
No arranqué `llama-server`, no usé la GPU (tampoco consulté `nvidia-smi`) y no modifiqué código. No verifiqué el hardware ni busqué modelos fuera del workspace.

## Siguiente paso
1. Restaurar o ubicar el GGUF (verificar SHA-256) y el binario `llama-server`; después correr el paso 1 de `ROADMAP.md` cuando se autorice usar la GPU. La nota del usuario en `ROADMAP.md` lo tiene en pausa.
2. Actualizar `ESTADO.md` con las cifras de arriba.
3. Decidir qué hacer con los dos cambios sin commitear.
