# Linaje Web y export JSONL sin secretos — 2026-11-12

Estado: avance local del goal activo. G1–G4 abiertas; sin commit ni push.

## Qué ya estaba cableado

- Panel GET autenticado: `/api/alaira/self-improving/lineage/panel`. Flag off → 404 `{ enabled: false, error: 'self-improving-disabled' }`. Plugin cliente no monta la página si el snapshot es null.
- Proyección sanitizada: decisiones, códigos (incl. `dsl-checkpoint-regression`), digests de perfil/marca. Rechaza claves/valores de payload.
- `ExperimentLedger.exportSnapshot` escribe JSONL **completo** al lado del SQLite (incluye `partitionMetrics` held-in/held-out, seeds, `auditRecord`, `sealedDecision`). Eso no es un export Web y no se expuso por HTTP.

Faltaba la ruta de producto para descargar un ledger usable en UI **sin** métricas held-out, trazas sealed, prompts ni credenciales.

## Cambio

- `projectSelfImprovingLineageExport` / `serializeSelfImprovingLineageJsonl`: una línea JSONL por registro, con identidad de cadena y decisión. Omite `partitionMetrics`, `seeds`, `auditRecord`, `sealedDecision`. Conserva reason codes y digests de transición/marca.
- `SelfImprovingHarness.exportLineageJsonl()` fail-closed si `enabled` es false.
- GET `/api/alaira/self-improving/lineage/export`: JSONL (`application/jsonl`), `content-disposition: attachment; filename="alaira-lineage.jsonl"`. Flag off → 404 JSON. Auth local igual que el panel. No GET/POST del snapshot crudo.
- La tarjeta de Plugins, solo en vista page y con panel presente, ofrece el mismo path same-origin (`download`). Summary y flag off no muestran el enlace.

No se arrancó el Web host del usuario, no se tocó `.dsh-home`, no hay GPU ni APIs de pago.

## Verificación

```powershell
node node_modules/vitest/vitest.mjs run packages/alaira/self-improving/tests/lineage-panel.spec.ts packages/client/ui-settings-self-improving-lineage/tests/card.client.spec.tsx
```

**2 archivos / 10 pruebas**, EXIT 0 (jsdom + SQLite temporal). Positivo: JSONL con `dsl-checkpoint-regression` y sin `partitionMetrics`/`meanP`/`heldOut`/`late-regression`/`auditRecord`. Negativo: export y panel 404 con flag off. Enlace de descarga solo con snapshot.

- `tsc -b` self-improving, self-improving-lineage, ui-settings-self-improving-lineage: EXIT 0.
- Oxlint de archivos tocados: EXIT 0.
- Bundles: self-improving 69,48 kB; lineage HTTP 3,64 kB; client `lib/client.js` 12,37 kB.
- Emparejamiento README self-improving EN/ZH: consistente.

## Límites

No es una campaña en el navegador ni validación científica. El snapshot crudo de archivo junto al SQLite sigue existiendo para el host; no se usa en Web. Tools userland siguen fuera de la lista del modelo. C0–C7 y G1–G4 abiertas.
