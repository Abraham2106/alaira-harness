# REPORTE: `explainGate` en `alaira-core`

Commit local `ef4def7` (`feat(gate): add explainGate per-rule report`) en la rama `feat/gate-explain`, creada desde `main` (`702de56`). Sin fusionar, sin push, sin trailers de IA.

## Cambios (6 archivos, 225 líneas agregadas)
- `src/gate/explain.ts` (nuevo): `explainGate(baseline, candidate, config)` y los tipos `GateRuleDetails` y `GateRuleExplanation`. Una entrada `{ id, statement, holds, detail }` por cada regla de `gateRulesFor(config.ablation)`, en ese orden; arreglo, entradas y `detail` congelados. `holds` sale de `rule.holds`.
- `src/gate/index.ts`: exporta la función y los dos tipos.
- `test/gate/explain.test.ts` (nuevo): 6 pruebas (orden y contenido, suma de violaciones, `samePlan` y `complete`, `ceiling` nulo, ablaciones contra `reasonCodes` de `evaluateGate`, congelado).
- `architecture.json`: `src/gate/explain.ts` en la capa `domain`.
- `types/gate/explain.d.ts` (nuevo) y `types/gate/index.d.ts`: generados con `tsc` y `scripts/sync-types.mjs`.

`git diff main..HEAD` no muestra cambios en `gate.ts`, `rules.ts` ni `promote.ts`.

## Comportamiento a tener presente
`explainGate` no lanza error con un `rho` inválido, a diferencia de `evaluateGate`. Con `rho` `NaN` o infinito, `ceiling` es `null`. Con un `rho` negativo y finito devuelve el techo calculado. La decisión sigue siendo de `evaluateGate`.

## Verificación sobre `ef4def7`, árbol limpio, Node `v24.22.1`
- `scripts/verify.mjs`: salida `0`.
  - N0 (checkers estáticos): `2/2`.
  - N1/N2 (mocks, unit y recursos locales; `test/**` y `packages/*`): `481/504` pasan, `0` fallan, `23` omitidas. Antes del cambio, en `702de56`: `475/498`, `0` fallan, `23` omitidas.
  - **N3 (modelo local / GPU real): `0`** corridas.
- `test/gate/*.test.ts`: `21/21` pasan (incluye las 6 nuevas).
- Chequeo de tipos `tsc -p .` (TypeScript `5.9.3` y `@types/node` `25.5.0`, tomados de la instalación global de `firebase-tools`; no se instaló nada): salida `0`.
- `sync-types --check`: `145` declaraciones verificadas.

## Incidencia durante el trabajo
La primera emisión de declaraciones usó `--rootDir src` con el `tsconfig.json` que también incluye `test/`. `tsc` terminó con errores `TS6059` y dejó `69` archivos `.d.ts` sin seguimiento dentro de `test/`. Comprobé que cada uno tenía su `.ts` al lado y una hora de modificación coincidente con esa emisión, y los borré. No entraron en el commit. La verificación de arriba es posterior al borrado.

## Fuera de alcance
- `ESTADO.md` no se actualizó. Sus cifras de `alaira-core` (`HEAD 73e009b`, `79` commits) no coinciden con este repo, donde `main` es `702de56` y la rama nueva tiene `2` commits.
- `REPORTE.md` queda sin commitear en el repo raíz.
