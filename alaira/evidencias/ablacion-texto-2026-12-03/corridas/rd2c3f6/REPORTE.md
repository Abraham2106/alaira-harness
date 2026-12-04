# REPORTE — `explainGate` en `alaira-core`

Commit local `052c159` (`feat(gate): add explainGate per-rule explanation`) en la rama `gate/explain-gate`, creada desde `main` (`51c6a74`). Sin push, sin fusionar a `main` y sin trailers de IA.

## Cambios (6 archivos, 214 líneas añadidas)
- `src/gate/explain.ts` (nuevo): `explainGate(baseline, candidate, config)` y los tipos `GateRuleExplanation` y `GateRuleDetails`. Una entrada por regla de `gateRulesFor(config.ablation)`, en su orden; `holds` sale del `holds` de cada regla; arreglo, entradas y detalles congelados.
- `src/gate/index.ts`: exporta la función y los dos tipos.
- `architecture.json`: `src/gate/explain.ts` en la capa `domain`.
- `types/gate/explain.d.ts` (nuevo) y `types/gate/index.d.ts`: declaraciones **escritas a mano**.
- `test/gate/explain.test.ts` (nuevo): 7 pruebas.

`src/gate/gate.ts`, `rules.ts` y `promote.ts` no tienen cambios.

## Verificación (Node `v24.22.1`, sobre el commit `052c159`)
- `N0`: `check-imports` OK; `check-architecture`: 145 archivos, 0 excepciones congeladas, sin violaciones nuevas.
- `N0/N1 (mocks/unit)`: `482/505` pasan, `0` fallan, `23` omitidas.
  - `test/**`: `475/498`, `23` omitidas.
  - `packages/*`: `7/7`.
  - `scripts/verify.mjs` rotula este total como `N1/N2` (incluye recursos locales).
  - Antes del cambio, `verify.mjs` en `main` daba `475/498`, `0` fallos, `23` omitidas.
- **`N3 (modelo local / GPU real)`: `0`.**
- `git status --short` en `alaira-core` tras el commit: limpio. `git rev-list --count HEAD`: `2`.

## No verificado
- Tipos: no encontré `tsc` en el `PATH`. No se hizo chequeo de tipos ni `scripts/sync-types.mjs --check`; los `.d.ts` pueden diferir de lo que genere el compilador.
- Las `23` pruebas omitidas no se ejecutaron.

## Comportamiento a tener en cuenta
- `explainGate` no valida `rho`. Con `rho` negativo o no finito, `evaluateGate` lanza `gate-config: invalid rho`, pero `explainGate` devuelve entradas (techo `null` si no es finito). Un reporte que use solo `explainGate` no detecta esa configuración inválida.
- `R3.ceiling` puede ser un número aunque `R3` no se cumpla (costo candidato malformado, costos incompletos o techo superado).

## Estado del workspace
`REPORTE.md` queda sin commitear en el repo raíz. No actualicé `ESTADO.md`.
