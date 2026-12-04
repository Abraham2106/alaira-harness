# B6 accept/reject sin C4 (host estándar, fixture) — 2026-11-12

Estado: avance local. **G1–G4 OPEN.** Goal **in_progress**. Sin commit/push, GPU, APIs de pago ni C0–C7.

## Qué se demostró (modelo fixture, `startSelfImprovingCampaignFromHost`)

Sin `gateAblation` (ni C4 ni C1):

1. **R3 reject:** overlay que sube calidad (`token-ok`) pero cobra 400+400 tokens por llamada → `kept`, ledger `R3`, **cero marcas**, puntero de bootstrap.
2. **Accept R1–R5:** overlay barato (`CANDIDATE_GOOD`, 4+4 tokens) que pasa held-in/held-out → `promoted`, marca `gamma-3`, `profileDigest`/`markDigest` en el puntero. Códigos de aceptación **sin** R2/R3.
3. **R1 reject:** overlay regresivo (`wrong`) sobre el perfil ya promovido → `kept`, ledger `R1`, **mismo** digest/marca activos. Autoría `AUTHORING_BASE` intacta.

`host-start.spec.ts`: **8/8**. `tsc -b` self-improving EXIT 0; oxlint del spec EXIT 0.

## R2 / seguridad

R2 en el gate es `violations !== 0` (hechos de auditoría deny/unavailable). Este fixture **no** genera denegaciones de tool-policy, así que no hay un candidato que falle solo por R2. El accept observa `violations = 0` (R2 no dispara). No se debilitó el gate. Un rechazo R2 positivo exigiría registros de auditoría de política, no un flag C4.

`process`/`network`/`admin` siguen fail-closed; eso no es C2/Progent.

## Qué sigue necesitando modelo real / GPU / clave

Campaña nativa, baseline G2, G3 sealed GPU, G4 C0–C7. Este B6 es controlado con fixture, no H1.

## Siguiente

**Solo bloqueos externos**, salvo B8 OS (sigue fail-closed a propósito).
