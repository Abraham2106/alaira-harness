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
