# Reporte: `explainGate` en `alaira-core`

Commit local `96f6b25` (`feat(gate): add explainGate per-rule explanation`), rama `main`. Sin push.

## Cambios

| Archivo | Cambio |
|---|---|
| `src/gate/explain.ts` | Nuevo: `explainGate(baseline, candidate, config)` y los tipos `GateRuleDetails` y `GateRuleExplanation`. |
| `src/gate/index.ts` | Exporta la función y los dos tipos. |
| `architecture.json` | Clasifica `src/gate/explain.ts` en la capa `domain`. |
| `types/gate/explain.d.ts`, `types/gate/index.d.ts` | Declaraciones **escritas a mano** (ver "No verificado"). |
| `test/gate/explain.test.ts` | Nuevo: 7 pruebas. |

`rules.ts`, `gate.ts` y `promote.ts` no se modificaron: el comportamiento de la compuerta no cambia. `holds` y `statement` salen de las propias reglas que devuelve `gateRulesFor(config.ablation)`.

## Comportamiento a tener en cuenta

- `explainGate` no valida `config.rho`. Con un `rho` negativo o `NaN`, `evaluateGate` lanza `gate-config: invalid rho`, pero `explainGate` devuelve entradas (con `NaN`, el techo es `null`; con un negativo finito, puede ser un número). No se pidió validación.
- `ceiling` depende solo del costo base y del techo calculado. Un costo candidato mal formado hace fallar R3, pero el techo se sigue informando.

## Verificación (Node 24.22.1)

`npm run check` (`scripts/verify.mjs`: imports, arquitectura, pruebas del núcleo y de `packages/`):

| Momento | N0 | N1/N2 | Fallos | Omitidas |
|---|---|---|---|---|
| Antes del cambio (`67b62e0`) | 2/2 | 475/498 | 0 | 23 |
| Después del commit (`96f6b25`, árbol limpio) | 2/2 | 482/505 | 0 | 23 |

- Las 7 pruebas nuevas pasan. Cubren orden y contenido de las entradas, ablaciones y coincidencia con `reasonCodes` de `evaluateGate`, `samePlan` y `complete`, suma de violaciones, `ceiling` nulo y límites, y congelado.
- La importación de `@alaira/core/gate` expone `explainGate` como función (con `--experimental-transform-types`).
- N3 (inferencia real): 0/0; no se cargó ningún modelo.

## No verificado

- **Chequeo de tipos:** no se ejecutó `tsc` (no está en el `PATH` y el repo no tiene `node_modules`). Node ejecuta el TypeScript sin comprobar tipos. Las declaraciones en `types/` no se generaron ni se compararon con `scripts/sync-types.mjs --check`; conviene regenerarlas cuando haya un compilador disponible.
- Las 23 pruebas omitidas siguen sin ejecutarse.

## Nota sobre el commit

El mensaje no lleva línea de coautoría de IA: el hook `commit-msg` del repositorio la rechaza. El hook no se desactivó.
