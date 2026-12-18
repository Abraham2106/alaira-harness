# Potencia estadística (`power.mts`)

Todo aquí es **cálculo exacto (binomial), sin inferencia**: no hay cifras MOCK ni REAL de modelos. Supuestos: resultados Bernoulli independientes, tasa base 0,5 (peor varianza) salvo que se indique, alfa unilateral 0,05, potencia 0,8.

```bash
node --experimental-transform-types --no-warnings alaira/eficiencia/power.mts alaira/campanas/dsh-api-v1/free-harness-arms-full.json --target 0.05,0.1
node --experimental-transform-types --no-warnings alaira/eficiencia/power.mts --tasks 80 --repetitions 10 --base 0.3 --target 0.05 --icc 0.2 --json
node --experimental-transform-types --no-warnings --test alaira/eficiencia/power.test.mts
```

Prueba: se acepta ganancia si `C - B >= k`; `k` es el menor umbral con tamaño exacto `<= alfa`. La potencia exacta es un diente de sierra en `n`: el reporte da el primer `n` que llega a 0,8 y el `n` estable (no vuelve a bajar en al menos `8 sqrt(n) + 20` resultados más). Verificado contra una enumeración exacta independiente para `n` chico y contra la normal `n = (z_a sqrt(2 p̄ q̄) + z_b sqrt(p1 q1 + p2 q2))^2 / d^2` (diferencia < 2%).

## Catálogos (`alaira-core/catalogs`, sin `archive/`)

| catálogo | tareas | held-in/out/sellado | familias (prefijo de id) | usado por |
|---|---|---|---|---|
| agent-v1 | 24 texto | 12/6/6 | ag-config, ag-csv, ag-filter, ag-index, ag-logs, ag-trace (4 c/u) | dsh-api-v1-r1 |
| agent-v1-hard | 24 texto | 12/6/6 | ah-chain, ah-count, ah-sum, ah-time (6 c/u) | hard-r1, components-r1, nemotron-free |
| agent-v1-mix | 24 texto | 12/6/6 | am-sum, ax-hop, ax-xref (8 c/u) | mix-r1/r2, mix-guarded, free-mix-nemotron, harness-arms |
| agent-v1-xl | 24 texto | 12/6/6 | ax-hop, ax-sum, ax-xref (8 c/u) | xl-r1, minimal-live-r1/r2 |
| confirmatory-alaira-owned | 16 (8 texto, 5 files, 3 git) | 8/4/4 | 12 familias chicas | ninguna en `campanas/` (lo usa `src/evals`) |
| product-v1 / product-v2 | 60 (46 texto, 14 files) | 30/16/14 | dev-01..20, test-f1..f8 | ninguna en `campanas/` |
| product-v5 | 40 (30 texto, 10 files) | 20/11/9 | dev-f1..f8, test-f1..f8 | inkling-v5 |

La partición sale de `hash(catalogHash, partitionSeed, modalidad)` con reparto 0,5/0,25/0,25 por modalidad. ax-hop y ax-xref (16 tareas) son idénticas en mix y xl; product-v1 y v2 comparten 51 de 60 manifiestos. Tareas agente únicas: 80.

**Unir catálogos:** sí, pero solo como catálogo nuevo (p. ej. `agent-v2-pool`, 80 tareas sin duplicados, semilla nueva) para campañas nuevas. Los directorios actuales no se tocan, así que su `catalogHash`, su semilla y sus particiones no cambian. Con 80 tareas: 40/20/20. Riesgos: dificultad heterogénea (las tareas siempre resueltas o nunca resueltas no aportan) y tareas held-in de campañas viejas que caen en held-out nuevo.

## Recomendaciones

**(a) Brazos del harness (completo vs mínimo, agent-v1-mix, N=10):** cada brazo evalúa held-in + held-out = 18 tareas × 10 = 180 resultados. Con eso detecta **+13,5 puntos** (held-in solo: +16,5). Para 10 puntos: 321 resultados por brazo, **N=18**; para 5 puntos: 1250, **N=70**. Con el pool de 80 tareas (60 evaluadas): N=6 y N=21. Si las repeticiones de una tarea están correlacionadas (icc 0,2), repetir no alcanza: hacen falta 90 y 350 tareas evaluadas a N=10.

**(b) R1 en agent-v1-mix (12/6/6, N=5 → 60/30 resultados):** la estimación anterior de 1237 por brazo es la normal con ambas varianzas en 0,5 (`2·0,25·(z_a+z_b)^2/0,05^2`); la exacta es **1250** (k=42), o sea N≈70 sobre las 18 tareas o N≈105 solo con held-in. La aceptación falsa de R1 sin margen se reproduce: **0,288** a N=5 (0,278 a N=10, 0,296 con base 0,2 u 0,8) y tiende a 1/4 con más datos, nunca a alfa. Con +5 puntos reales R1 acepta solo 0,51. R1 necesita un margen o una prueba con alfa explícito (frente gamma-4).
