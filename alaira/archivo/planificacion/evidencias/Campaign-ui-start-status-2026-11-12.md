# UI de campaña local (status/start) — 2026-11-12

Estado: avance local del MVP. G1–G4 abiertas; **G2 OPEN** (live Codex 0/6 por cuota). Sin commit ni push. Flag default `enabled=false`. Esto **no** es una campaña G4.

## Cambio

- `GET /api/alaira/self-improving/campaign/status` y `POST /api/alaira/self-improving/campaign/start`.
- Flag off → 404 `{ enabled: false, error: 'self-improving-disabled' }`.
- Host sealed o start solapado → 409 (`campaign-mode-required` / `campaign-already-running`).
- Recibo de start: `campaignId`, `roundsCompleted`, `stopReason`. Sin métricas held-out, seeds ni payloads sealed.
- Plugins: botón Start solo con panel presente (vista page). Summary y snapshot null no muestran el control.

No se arrancó C0–C7, no hay GPU, no se tocó `.dsh-home`.

## Verificación

```powershell
pnpm exec vitest run packages/alaira/self-improving/tests/lineage-panel.spec.ts packages/client/ui-settings-self-improving-lineage/tests/card.client.spec.tsx
```

**2 archivos / 13 pruebas**, EXIT 0.

- `tsc -b` self-improving, self-improving-lineage, ui-settings-self-improving-lineage: EXIT 0.
- Oxlint `--type-aware` de archivos tocados: EXIT 0.
- Bundles: self-improving 71,28 kB; lineage HTTP 5,91 kB; client `lib/client.js` 14,76 kB.
- README EN/ZH emparejados.

## Límites

Start dispara el loop ordinario del host (si el flag está on). No es protocolo científico. process/network/admin siguen fail-closed. G2 no se cierra con esta UI.
