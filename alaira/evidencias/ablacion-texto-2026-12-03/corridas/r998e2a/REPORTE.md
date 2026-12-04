# REPORTE: explainGate en alaira-core

## Cambios
Commit local `5e5ef9f` en la rama `feat/explain-gate` de `alaira-core` (base `82c0349`; `main` no se movió; sin push).

| Archivo | Cambio |
|---|---|
| `src/gate/explain.ts` | Nuevo: `explainGate(baseline, candidate, config)` y los tipos `GateRuleDetails` y `GateRuleExplanation` |
| `src/gate/index.ts` | Exporta la función y los dos tipos |
| `architecture.json` | `src/gate/explain.ts` en la capa `domain` |
| `types/gate/explain.d.ts`, `types/gate/index.d.ts` | Declaraciones **escritas a mano** (ver "No verificado") |
| `test/gate/explain.test.ts` | Nuevo: 6 pruebas |

`gate.ts` y `rules.ts` no se modificaron. `holds` sale de `rule.holds` y la lista de reglas de `gateRulesFor(config.ablation)`.

## Comportamiento a tener presente
- `explainGate` no valida `config.rho`. Con un `rho` inválido, `evaluateGate` lanza `invalid rho`, pero `explainGate` devuelve entradas: `ceiling` es `null` si el techo no es finito; con un `rho` negativo y finito devuelve el techo calculado. Quien la use sola no recibe ese error.
- `ceiling` depende solo del costo base y del techo. Un costo candidato mal formado se informa tal cual.

## Verificación
Comando: `.runtime\node-v24.22.1-win-x64\node.exe --experimental-transform-types alaira-core\scripts\verify.mjs`

| | Antes (`82c0349`) | Después (`5e5ef9f`, árbol limpio) |
|---|---|---|
| N0 (chequeos estáticos) | 2/2 | 2/2 |
| N1/N2 (mocks, unitarias y recursos locales) | 475/498 pasan, 0 fallan, 23 omitidas | 481/504 pasan, 0 fallan, 23 omitidas |
| N3 (modelo real) | 0/0 (N3: 0) | 0/0 (N3: 0) |

Además, `test/gate/*.test.ts`: 21/21 pasan.

Las pruebas nuevas cubren: orden, enunciado, veredicto y detalle por regla; las ablaciones y su coincidencia con los `reasonCodes` de `evaluateGate`; `samePlan` y `complete` en ambos lados; la suma de violaciones del candidato; los casos de `ceiling` nulo; y el congelado del resultado sin congelar la entrada.

## No verificado
- **Chequeo de tipos:** no encontré `tsc` en el PATH ni `node_modules` en las rutas revisadas, y Node ejecuta el TypeScript sin comprobar tipos.
- **Declaraciones:** por lo mismo, no se generaron con el compilador ni se corrió `scripts/sync-types.mjs --check`. Conviene regenerarlas cuando haya `tsc`.
- Las 23 pruebas omitidas no se revisaron; el número es igual antes y después.
- `ROADMAP.md`, citado en `AGENTS.md`, no está en este workspace.
