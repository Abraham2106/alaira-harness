# Linaje UI: hook de inject y filtro de razones sealed — 2026-11-12

Estado: avance local del goal activo. G1–G4 abiertas; sin commit ni push.

## Hallazgo verificado en el árbol actual

El ciclo host de noviembre 12 ya no coincide con los P1 del reporte del 11: `createProposer` entrega `modelHook`; el prompt del proposer incluye evidencia held-in; cada evaluación usa un snapshot de perfil; R1–R5 y el checkpoint sealed con rollback tienen recibos propios. No se rehicieron esas rutas.

Sí permanecía un corte de integración del linaje:

- El panel serializaba el JSON completo y rechazaba cualquier substring `dsl`. Un rollback sealed con `dsl-checkpoint-regression` (obligatorio en el ledger) no podía proyectarse. Fuentes: `packages/alaira/self-improving/src/lineage-panel.ts`, `packages/alaira/experiment-ledger/src/ledger.ts`.
- El plugin cliente inyectaba una función `useLineagePanel` dentro de `hooks`. El renderer solo enlaza observables (`HostObservable`) y nombra el prop `use<Name>`. Esa cara no compilaba contra el contrato de slots y remontaba la página en cada probe. Fuente: `packages/client/ui-settings-self-improving-lineage/src/client/lineage-panel-controller.ts`.

## Cambio

La sanitización recorre claves prohibidas y el JSON de digests/decisiones **sin** `reasonCodes`. Los códigos de gate grabados, incluido `dsl-checkpoint-regression`, llegan al panel. Un campo extra `partitionMetrics` sigue rechazándose.

El controlador publica un `SnapshotStore` llamado `lineagePanel`. La tarjeta lee `props.useLineagePanel`. El slot se monta una vez cuando hay snapshot y no se recrea en cada actualización.

Esto no acredita una campaña real en el navegador, exportación JSONL ni superficies distintas de prompts.

## Verificación focalizada

- `tsc -b` de `packages/alaira/self-improving` y `packages/client/ui-settings-self-improving-lineage`: código 0.
- Vitest: 2 archivos / 6 pruebas, incluidas proyección sealed con esas razones, rechazo de `partitionMetrics` y render de la tarjeta.
- Bundles de ambos paquetes: self-improving 66,43 kB; client `lib/client.js` 11,77 kB.
- Oxlint de los archivos tocados: código 0. Emparejamiento bilingüe del README de self-improving regrabado.
- Modelos fixture / jsdom. No hubo campaña paga, GPU ni `build:check` agregado.

## Pendiente inmediato del goal (sin reducir el objetivo)

Siguen el build agregado, evaluación efectiva de skills/tools/guards/verifiers, evidencia reconstruible de sesiones reales, exportación de linaje y las campañas C0–C7. G1–G4 abiertas.
