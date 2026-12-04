# REPORTE — explainGate en alaira-core

Commit local `9c094b0` en la rama `feat/explain-gate` (base `a8b355c` en `main`). Sin push, sin merge y sin trailers de IA.

## Cambios
- `src/gate/explain.ts` (nuevo): `explainGate(baseline, candidate, config)` y los tipos `GateRuleDetails` y `GateRuleExplanation`. Una entrada `{ id, statement, holds, detail }` por cada regla de `gateRulesFor(config.ablation)`, en orden de reporte. `holds` sale de la propia regla. Arreglo, entradas y `detail` congelados; las entradas de la función no se congelan.
- `src/gate/index.ts`: exporta la función y los dos tipos.
- `architecture.json`: `src/gate/explain.ts` en la capa `domain`.
- `types/gate/explain.d.ts` (nuevo) y `types/gate/index.d.ts`: declaraciones **escritas a mano**.
- `test/gate/explain.test.ts` (nuevo): 6 pruebas (orden, textos y detalles; coincidencia con `evaluateGate` bajo ablaciones; `samePlan` y `complete`; `ceiling` nulo; congelado; `rho` inválido).

`gate.ts` y `rules.ts` no se modificaron.

## Decisión tomada
Con `rho` negativo o no finito, `explainGate` lanza `gate-config: invalid rho`, igual que la compuerta. El pedido no lo especificaba.

## Verificación (tras el commit)
`..\.runtime\node-v24.22.1-win-x64\node.exe --experimental-transform-types scripts\verify.mjs`, salida 0:
- Node 24.22.1, rama `feat/explain-gate`, HEAD `9c094b0`, 0 rutas sucias.
- N0 (chequeos estáticos): 2/2.
- N1/N2 (mocks, unitarias y recursos locales): 481/504 aprobadas, 0 fallidas, 23 omitidas. Antes del cambio: 475/498, 0 fallidas, 23 omitidas.
- N3: 0 (0/0; no se cargó ningún modelo).

Aparte: `test/gate/explain.test.ts` 6/6, e importar `@alaira/core/gate` expone `explainGate` como función.

## No verificado
- No se hizo chequeo de tipos con `tsc`: no lo encontré en el PATH ni en los `node_modules` del workspace o de `alaira-core` (no existen). Por eso las declaraciones de `types/` no se generaron ni se comprobaron con `scripts/sync-types.mjs --check`.
- `ROADMAP.md`, citado en `AGENTS.md`, no está en el workspace.
