# Reporte: `explainGate` en `alaira-core`

Commit local: `69e168b` — `feat(gate): add explainGate per-rule report` (rama `main`, sin push).

## Cambios
- `src/gate/explain.ts` (nuevo): `explainGate(baseline, candidate, config)` y los tipos `GateRuleDetails` y `GateRuleExplanation`. Una entrada `{ id, statement, holds, detail }` por cada regla de `gateRulesFor(config.ablation)`, en su orden. Arreglo, entradas y detalles congelados.
- `src/gate/index.ts`: exporta la función y los tipos.
- `test/gate/explain.test.ts` (nuevo): valores por regla, ablaciones y coincidencia con `reasonCodes` de `evaluateGate`, `samePlan` y `complete`, casos de `ceiling` nulo, congelado.
- `architecture.json`: `src/gate/explain.ts` asignado a la capa `domain`.
- `types/gate/explain.d.ts` (nuevo) y `types/gate/index.d.ts`: declaraciones **escritas a mano**.

`rules.ts` y `gate.ts` no se modificaron.

## Decisiones
- `holds` sale de `rule.holds`. El `detail` se calcula en `explain.ts`; la fórmula del techo de R3 queda repetida respecto de `rules.ts`, así que un cambio en una debe reflejarse en la otra.
- `explainGate` no valida `rho`. Con un `rho` inválido devuelve un resultado, mientras `evaluateGate` lanza `gate-config: invalid rho`. El pedido no definía este caso.
- El commit no lleva línea de crédito de IA: el hook `commit-msg` del repositorio las rechaza.

## Verificación (Node 24.22.1, antes del commit, con el mismo contenido)
`node --experimental-transform-types --no-warnings scripts/verify.mjs` terminó con código 0:
- **N0:** 2/2 (`check-imports`, `check-architecture`).
- **N1/N2:** 480 de 503 pasan, 0 fallan, 23 omitidas (`test/**` y `packages/*/test/**`).
- **N3:** ninguna; no se cargó ningún modelo.

Aparte, `test/gate/*.test.ts`: 20/20, sin omisiones.

## No verificado
- **Comprobación de tipos:** no se ejecutó `tsc` (no estaba en el `PATH` ni en las carpetas npm globales revisadas). Node solo transforma los tipos, no los comprueba.
- **Declaraciones:** no se ejecutó `scripts/sync-types.mjs --check`. Conviene regenerarlas con `tsc` y comparar.
- **Pruebas omitidas:** las 23 incluyen casos con Docker, DeepSeek Harness real, capturas de Git nativo y aislamiento; no se habilitaron.
