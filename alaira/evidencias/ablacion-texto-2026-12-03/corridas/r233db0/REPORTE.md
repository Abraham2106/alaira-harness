# REPORTE — `explainGate` en `alaira-core`

## Commit
- Rama local `explain-gate` (creada desde `main`; **sin fusionar**, sin push).
- `817816a` — `feat(gate): add explainGate, a frozen per-rule explanation of the gate`.
- `git rev-list --count HEAD`: `2`. `git status --short` en `alaira-core` tras el commit: vacío.
- Sin trailer `Co-Authored-By` (límite de `AGENTS.md`).

## Cambios
| Archivo | Cambio |
|---|---|
| `src/gate/explain.ts` | Nuevo: `explainGate` y tipos `GateRuleExplanation`, `GateRuleDetails` |
| `src/gate/index.ts` | Exporta la función y los dos tipos |
| `test/gate/explain.test.ts` | Nuevo: 16 pruebas |
| `architecture.json` | `src/gate/explain.ts` en la capa `domain` |
| `types/gate/explain.d.ts`, `types/gate/index.d.ts` | Declaraciones **escritas a mano** |

`gate.ts`, `rules.ts` y `promote.ts` no cambiaron. `holds` sale de la propia regla (`rule.holds`).

## Verificación (Node `v24.22.1`, `scripts/verify.mjs`)
| | Antes (`293cd3c`) | Después (`817816a`) |
|---|---|---|
| `N0` (checkers: imports, arquitectura) | `2/2` | `2/2` |
| `N1/N2` (mocks, unit y recursos locales) | `475/498`, `0` fallos, `23` omitidas | `491/514`, `0` fallos, `23` omitidas |
| `N3` (modelo local / GPU real) | **`0`** | **`0`** |

- `test/gate/*.test.ts`: `31/31`.
- Importar `@alaira/core/gate` con `--experimental-transform-types` expone `explainGate` como función. Un primer intento sin esa opción falló en `src/userland/types.ts:55` (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`); es la opción que usan los scripts del repo.

Las pruebas cubren: orden y cifras de `R1–R5`, `samePlan` y `complete` con cada lado en falso, `ceiling` nulo y cero, ablaciones (reglas listadas y coincidencia con `reasonCodes` de `evaluateGate`) y congelado sin congelar las entradas.

## No verificado
- **Chequeo de tipos (`tsc`) no ejecutado:** no encontré TypeScript en el PATH ni en el workspace. Las pruebas corren sin comprobar tipos.
- **`types/` sin validar con `sync-types.mjs --check`:** las declaraciones a mano pueden diferir de las que genera `tsc`. Conviene regenerarlas cuando haya un compilador.

## Comportamiento a tener en cuenta
- `explainGate` no lanza error con un `rho` inválido; `evaluateGate` sí. Con `rho` `NaN` o infinito, `ceiling` es `null`. Con un `rho` negativo, el techo finito se informa tal cual.
- Un `ceiling` numérico no implica que `R3` pase: también exige costos completos y un costo candidato válido.
