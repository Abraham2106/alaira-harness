# Reporte: `explainGate`

Repositorio `alaira-core`, rama local `feat/explain-gate` (creada desde `main`), commit `16d52f6`. Sin push, sin merge a `main` y sin trailers de IA.

## Cambios

| Archivo | Cambio |
|---|---|
| `src/gate/explain.ts` (nuevo) | `explainGate(baseline, candidate, config)` y los tipos `GateRuleExplanation` y `GateRuleDetails` |
| `src/gate/index.ts` | Exporta la función y los dos tipos |
| `test/gate/explain.test.ts` (nuevo) | 5 pruebas |
| `architecture.json` | `src/gate/explain.ts` en la capa `domain` |
| `types/gate/explain.d.ts` (nuevo), `types/gate/index.d.ts` | Declaraciones **escritas a mano** |

`gate.ts` y `rules.ts` no se modificaron: la compuerta se comporta igual. `explainGate` toma `id`, `statement` y `holds` de las reglas que devuelve `gateRulesFor(config.ablation)`. El arreglo, cada entrada y cada `detail` van congelados; las entradas de la función no se congelan ni se modifican.

## Decisión a revisar

`explainGate` **no lanza con un `rho` inválido** (negativo, `NaN` o infinito), a diferencia de `evaluateGate`, que lanza `gate-config: invalid rho`. El pedido no incluía esa validación. Consecuencia: con un `rho` negativo se obtiene una explicación con un techo finito para una configuración que la compuerta rechaza. Si debe lanzar igual que la compuerta, es una línea y una prueba.

## Verificación

Comando: `.runtime\node-v24.22.1-win-x64\node.exe --experimental-transform-types alaira-core\scripts\verify.mjs`

| Nivel | Antes (`b981225`) | Después (`16d52f6`, 0 rutas sucias) |
|---|---|---|
| N0 (chequeos estáticos) | 2/2 | 2/2 |
| N1/N2 (mocks, unitarias y recursos locales) | 475/498, 0 fallidas, 23 omitidas | 480/503, 0 fallidas, 23 omitidas |
| N3 (modelo local / GPU real o API autorizada) | N3: 0 (0/0) | N3: 0 (0/0) |

Además:
- Pruebas de `test/gate/*.test.ts`: 20/20.
- Importar `@alaira/core/gate` con `--experimental-transform-types` expone `explainGate` como función.

Las 5 pruebas nuevas cubren: orden y valores de las cinco reglas; coincidencia de las reglas incumplidas con `reasonCodes` de `evaluateGate` en 6 configuraciones de ablación; `samePlan` con cada contexto en falso; en R3, costos incompletos, `ceiling` nulo por costo base inválido o techo no finito, y costo candidato inválido; y congelamiento.

## No verificado

- **Chequeo de tipos:** no se ejecutó `tsc` (no está en el `PATH` y no vi una instalación en el workspace). Node ejecuta las fuentes sin comprobar tipos.
- **Declaraciones `.d.ts`:** al no haber build de TypeScript, no se corrió `scripts/sync-types.mjs --check`. Conviene regenerarlas cuando haya `tsc`.
- **`ROADMAP.md`:** `AGENTS.md` lo cita como orden de trabajo, pero no está en este workspace.
