# REPORTE — `explainGate` en `alaira-core`

Commit local: `600772d` (`feat(gate): add explainGate per-rule report`), rama `main`, sin push.

## Cambios

| Archivo | Cambio |
|---|---|
| `src/gate/explain.ts` | Nuevo. `explainGate(baseline, candidate, config)` y los tipos `GateRuleDetails` y `GateRuleExplanation`. |
| `src/gate/index.ts` | Exporta la función y los dos tipos. |
| `types/gate/explain.d.ts`, `types/gate/index.d.ts` | Declaraciones escritas a mano (ver "No verificado"). |
| `architecture.json` | `src/gate/explain.ts` registrado en la capa `domain`. |
| `test/gate/explain.test.ts` | 7 pruebas nuevas. |

`rules.ts` y `gate.ts` no se modificaron: el comportamiento de la compuerta es el mismo.

## Comportamiento

- Devuelve una entrada `{ id, statement, holds, detail }` por cada regla de `gateRulesFor(config.ablation)`, en ese orden. `holds` sale de `rule.holds`.
- El arreglo, cada entrada y cada `detail` van congelados. Los objetos de entrada no se congelan.
- A diferencia de `evaluateGate`, `explainGate` **no lanza** con un `rho` inválido. Con `rho` `NaN` o infinito, `ceiling` es `null`. Con `rho` negativo y finito devuelve el techo calculado, y `holds` de R3 puede ser `true`. Para decidir hay que usar `evaluateGate`.
- La fórmula del techo de R3 está repetida en `explain.ts` porque `rules.ts` no la expone. Si cambia en `rules.ts`, hay que cambiarla también aquí.

## Verificación

Node 24.22.1, con `node --experimental-transform-types --no-warnings scripts/verify.mjs` (comprobación de imports y arquitectura, pruebas de `test/` y de `packages/*/test/`).

| Momento | N0 | N1/N2 | Problemas |
|---|---|---|---|
| Antes del cambio (`89ce6ae`) | 2/2 | 475/498 pasan, 0 fallan, 23 omitidas | ninguno |
| Después del commit (`600772d`, árbol limpio) | 2/2 | 482/505 pasan, 0 fallan, 23 omitidas | ninguno (salida 0) |

Además:
- `test/gate/explain.test.ts` por separado: 7/7. Cubre orden y contenido, ablaciones (con coincidencia entre `holds` y los `reasonCodes` de `evaluateGate`), `samePlan`, suma de violaciones, `complete`, `ceiling` nulo y congelado.
- Importar `@alaira/core/gate` expone `explainGate` como función.

## No verificado

- **Tipos:** no encontré `tsc` en el entorno, así que no se hizo chequeo de tipos. Las declaraciones de `types/gate/` no se generaron ni se compararon con `scripts/sync-types.mjs --check`; conviene hacerlo cuando haya TypeScript disponible.
- **N3:** 0/0. No se cargó ningún modelo local.

## Notas

- El mensaje del commit no lleva línea de coautoría de IA porque el hook `commit-msg` del repositorio las rechaza.
- `REPORTE.md` está en la raíz del workspace y no se incluyó en ningún commit.
