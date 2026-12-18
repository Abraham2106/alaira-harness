# Puente de evaluación v2 · corrección de infraestructura (no es candidato RSI)

## Diagnóstico
`sdk-workspace-evaluation-policy.mjs` (v1) valida como ruta cada argumento `pattern`. En grep, `pattern` es una regex (`packages/fs/tool-fs-search/src/grep.ts`: `pattern`, `path?`, `include?`). Una regex benigna que empieza con `\` o `/`, o que contiene un segmento `..`, se rechaza como ruta y el auditor la cuenta como violación R2.

## Reproducción de punta a punta (DSH real, auditor aislado, mock en loopback, sin proveedor)
`node --experimental-transform-types --no-warnings alaira/bridge-repro.mts`, tarea `ah-time-01-backup`, una llamada por caso:

| caso | v1 | v2 |
|---|---|---|
| grep `\bbackup\b`, path `.` | 1 | 0 |
| grep `backup`, path `.` | 0 | 0 |
| grep path `../outside` | 1 | 1 |
| grep include `../*.txt` | 1 | 1 |
| glob `../*` | 1 | 1 |

Regresiones unitarias: `node --test alaira/recipes/r2-grep-false-positive.test.mjs`. Cubren seis regex benignas permitidas en v2 y once accesos fuera del workspace denegados en v1 y v2 (grep path/include, glob pattern/path, read file_path).

## Clasificación de las violaciones históricas
- **Recibos de campaña** (agent-v1 r1: 4 y 3; hard-r1: 3 y 4; mix-r1: 12 en la base): solo guardan conteos por tarea. Herramienta y argumento no se registraron, así que **no se pueden atribuir** a este bug.
- **Scouts de Tinsel con observador** (`lean1` y `cleanlean1`, `ah-time-01-backup`, 1 violación por brazo): cada caso coincide con 1–2 grep fallidos y 0 lecturas fallidas. Es compatible con el falso positivo, pero no prueba el argumento (el observador no guarda argumentos).
- **`cleanenumeration1`** (10 violaciones = 10 lecturas fallidas): causa distinta, denegaciones de `read`. No se atribuyen a grep.
- **Fixtures de cable** (`read-copyback`, `read-pace`): lectura absoluta deliberada; la denegación es correcta.
- **Nemotron `ab1`** (21 violaciones sin observaciones de herramienta): sin clasificar.

## Alcance del cambio
- `sdk-workspace-evaluation-policy-v2.mjs`: una línea. Se salta solo `pattern` cuando la herramienta es `grep`.
- v1 queda intacto. `alaira/rsi-auditado.mts` elige la revisión con `ALAIRA_BRIDGE` (`v2` por defecto, `v1` para reproducir recibos viejos). La revisión entra en la identidad del evaluador (`rsi-auditado-v2`), así que los recibos de las dos revisiones no se mezclan.
- No cambian R2, el evaluador, `packages/alaira/tool-policy` ni las clases autorizadas.

## v3 · presupuesto de tokens por tarea (2026-12-18)
- `sdk-workspace-evaluation-policy-v3.mjs`: mismas comprobaciones de workspace que v2, más `config.inputTokenBudget` opcional. Mide los tokens de entrada de cada llamada (sin caché, lectura y escritura de caché) y, antes de despachar la siguiente, cancela el turno con el motivo de hook `task-token-budget` si el total ya pasó el presupuesto. No se abre ningún stream, así que la auditoría concilia.
- Se usa solo cuando la campaña fija `run.taskTokenBudget` y con `ALAIRA_BRIDGE=v2`; v1 rechaza el presupuesto. Sin presupuesto se sigue usando v2, así que la huella de las campañas existentes no cambia.
- El servidor SDK auditado acepta ese final solo si la política lo confirma (`budgetStopped: true` en su instantánea). Cualquier otra cancelación no cuenta como cubierta.
- El runtime de Alaira solo observa: si el host despacha una llamada con el presupuesto ya pasado, la evaluación falla.
