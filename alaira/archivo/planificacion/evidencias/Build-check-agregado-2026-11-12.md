# Build agregado host+client (`pnpm run build:check`) — 2026-11-12

Estado: avance local del goal activo. G1–G4 abiertas; sin commit ni push.

## Cómo está definido el chequeo

`package.json`: `"build:check": "tsx scripts/build.ts --scope check"`.

Eso corre en paralelo `tsc -p tsconfig.host.json` y `tsc -p tsconfig.client.json` (el host con `--max-old-space-size=4096`). Es typecheck del programa agregado; **no** emite y **no** recompila referencias. Las declaraciones de paquetes tienen que existir en disco. No se debilitó el grafo ni se excluyeron paquetes fallidos.

`tsconfig.host.json` ya referencia los paquetes Alaira (incluido lineage). `tsconfig.client.json` referencia `packages/client/ui-settings-self-improving-lineage`.

## Qué ya era cierto

El FAIL de 2026-11-11 (`.runtime/goal-build-check-2026-11-11.log`) era sobre todo TS6307: tests del agregado importaban `../src/*.ts` y el host no tenía esas fuentes en su `include`. Con las `references` actuales y las declaraciones emitidas, ese patrón **ya no aparece**.

Tampoco fallaron en este pase paquetes DeepSeek oficiales ni remote-control. No se silenciaron.

## Prerrequisito honesto

Antes del check se emitieron declaraciones de referencias:

```powershell
pnpm exec tsx scripts/compile-referenced-projects.ts host   # EXIT 0, ~60 s
pnpm exec tsx scripts/compile-referenced-projects.ts client # EXIT 0, ~88 s
```

Sin eso, `tsc -p` reporta TS6305 (p. ej. `local-models` `driver-audit.d.ts`). Eso no es un atajo: es el contrato documentado de `build:check`.

## Primera pasada real (antes de arreglar tipos)

```powershell
pnpm run build:check
```

cwd: `deepseek-harness`. EXIT 1. Log: `.runtime/goal-build-check-2026-11-12.log` (reescribido en pases posteriores).

- Client FAIL 161,31 s: tarjeta de linaje `as LineagePanelCardProps` sin overlap con `GlobalStandardProps`.
- Host FAIL 292,71 s: tipos en tests Alaira (unions, `exactOptionalPropertyTypes`, `resolveModel` → `undefined`, `FakeWorkspaceSession` vs `DockerEvaluationSession`, `RequestMessage` de sistema, locals no usados). Cero TS6307.

## Arreglos (paquetes Alaira propios)

- Tests: `as unknown as LineagePanelCardProps`; narrowing de `CandidateDiffDecision`; `resolveModel` fixture con `{ provider, id, name }`; config sealed explícita `SelfImprovingHarnessHostConfig`; `createMessage` para system; `profileOf` sin parámetro muerto; traces de held-in tipadas como `CampaignKernelResult`.
- Producto mínimo: `DockerEvaluationRunner.openSession` → `EvaluationWorkspaceSession` (el fake in-memory es el contrato de tests de archivos, no un contenedor Docker).
- `ProposerSession` = cost / propose / cancel; el loop del campaign acepta stubs sin fingir la clase completa.

No se tocó `.runtime/alaira-smoke-home`. No se mató llama-server. No se borraron homes.

## Pase que cierra el slice

```powershell
pnpm run build:check
```

cwd: `deepseek-harness`. **EXIT 0**. Log: `Alaira Harness/.runtime/goal-build-check-2026-11-12.log`.

```
run-gates: PASS client aggregate check (45.88s)
run-gates: PASS host aggregate check (197.05s)
run-gates: 2 passed, 0 failed, 0 skipped in 197.05s.
```

Comandos internos: `tsc -p tsconfig.client.json`; `node --max-old-space-size=4096` + `tsc -p tsconfig.host.json`.

## Límites (no se cierran)

- Tools userland siguen fuera de la lista de tools del modelo.
- No es UI Web viva ni export de linaje sin secretos (siguiente slice).
- No es `tsdown` de todos los paquetes, campañas C0–C7, ni G1–G4.
- El check no sustituye tests, bundles ni GPU.
