# Radiografía de tokens y del prefijo · 2026-12-06

Sin llamadas al proveedor. Reproducir:

```
node alaira/recipes/xray-tokens.mjs
node --experimental-transform-types --no-warnings alaira/prefix-xray.mts        # DSH real contra mock en loopback
node --test alaira/recipes/r2-grep-false-positive.test.mjs
```

## Dónde se van los tokens (recibos guardados, Tinsel)

| corrida | verificadas | llamadas | tokens | por verificada | contexto ambiental (estimado) | salida | entrada propia por llamada |
|---|---|---|---|---|---|---|---|
| agent-v1 r1, base | 18/18 | 61 | 470.063 | 26.115 | 79,4 % | 0,45 % | 1.556 |
| agent-v1-hard r1, base | 18/18 | 115 | 1.028.004 | 57.111 | 68,4 % | 0,55 % | 2.775 |
| agent-v1-hard r1, candidato | 18/18 | 109 | 977.704 | 54.317 | 68,2 % | 0,53 % | 2.808 |
| mix r1, base | 15/18 | 362 | 8.182.164 | 545.478 | 27,1 % | 0,26 % | 16.430 |

"Ambiental" = llamadas × 6.115 tokens. Esa cifra sale de un único par de la misma tarea (`ah-chain-01-canary`) con las mismas 6 llamadas: 47.141 tokens de entrada sin frontera (`scout-tinsel-lean1`) y 10.450 con frontera (`scout-tinsel-cleanlean1`). Son corridas distintas del mismo día. Es una estimación, no una medición por llamada.

## Qué es el contexto ambiental (medido en bytes, primera solicitud, misma tarea)

`alaira/prefix-xray.mts` corre la tarea por el mismo `DshSdkTaskEvaluator` auditado contra un mock local:

| configuración | bytes | esquemas | sistema | otros mensajes | AGENTS.md / skills |
|---|---|---|---|---|---|
| campaña actual (`rsi-auditado.mts`) | 47.632 | 14.651 (20 herramientas) | 4.008 | 28.824 | sí / sí |
| + frontera de contexto | 20.930 | 14.287 (19) | 4.008 | 2.486 | no / no |
| + frontera + read/glob/grep | 8.010 | 1.987 (3) | 3.378 | 2.496 | no / no |
| perfil con `userland/harness/components.json` | 8.020 | 1.987 (3) | 3.378 | 2.506 | no / no |

Causa: el directorio de trabajo de la campaña vive dentro del repo. DSH hereda el `AGENTS.md` de arriba y el catálogo de 22 skills de desarrollo de DSH (más la herramienta `skill`) y los reenvía en cada llamada. Nada de eso sirve para la tarea. Los scouts lo apagaban con `context-boundary.yml`; el lanzador de campaña nunca lo hizo.

Dato aparte: quitar 17 esquemas de herramientas (12,6 KB) ahorró solo unos 140 tokens por llamada en el par `cleanlean1` (10.588 → 9.729 en canary). El proveedor parece contar poco los esquemas. La palanca grande es el ambiental, no las herramientas.

## Violaciones R2: causa raíz

En todos los scouts de Tinsel, las violaciones vienen de llamadas grep o read que el puente bloqueado rechaza. `sdk-workspace-evaluation-policy.mjs` revisa `pattern` como si fuera una ruta (`PATH_KEYS`). Por eso una regex benigna que empieza con `\` o `/`, o que contiene un segmento `..`, se lee como ruta absoluta y se cuenta como violación. Las regresiones fijan cinco casos benignos en `alaira/recipes/r2-grep-false-positive.test.mjs`. El arreglo deseado queda como `todo`: el puente es política de auditoría y cambiarlo requiere tu decisión.

## Límite estructural del gate

R1 exige que el éxito suba en held-in o en held-out. Con Tinsel en 18/18 en hard y en agent-v1, ningún candidato que solo ahorre tokens puede pasar R1, sin importar el ahorro. Sumar un criterio de eficiencia sin tocar R1 no alcanza: R1 sigue rechazando todo en el techo.

## Hipótesis priorizadas (ahorro esperado / esfuerzo)

1. **Frontera de contexto como componente del perfil.** Ya implementado (`userland/harness/components.json`, lista cerrada). Proyección para hard: (1.028.004 − 703.225)/18 ≈ 18.000 por tarea verificada, unas 3,2 veces menos. Es proyección, no medición.
2. **Superficie de 3 herramientas.** Ahorro chico en tokens (unos 140 por llamada), pero menos opciones para errores de herramienta.
3. **Arreglo del falso positivo de grep en el puente** (requiere tu autorización): ataca la meta 4 directamente.
4. **Historial y salidas de herramientas** (lo que queda: unos 2,8 mil por llamada en hard, 16 mil en mix). Truncado con recuperación bajo demanda. Es la palanca para bajar de 18 mil hacia 6 mil.
5. Lecturas agrupadas: ya refutada en desarrollo (+81,3 % de tokens, `RSI-READ-BATCH.md`).
