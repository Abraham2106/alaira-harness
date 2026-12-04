# workspace-write mediado en la sesión de archivos — 2026-11-12

Estado: avance local del goal activo. G1–G4 abiertas; sin commit ni push.

## Qué ya era cierto

- Tools `read-only` con handler en el snapshot aislado son invocables (hijo Node, JSON).
- `process` / `network` / `admin` siguen fuera de la lista.
- `EvaluationFiles` ya mediaba `read_file` / `write_file` sobre `EvaluationWorkspaceSession` (in-memory o Docker `/work`), no el filesystem del host.

Faltaba componer `workspace-write` userland con esa sesión.

## Cambio honesto

- Overlay admite `workspace-write` con handler (digest del manifest).
- El handler **no** escribe el host: debe devolver exactamente `{ writes:[{ path, text }] }` (1–8 entradas).
- `ModelTaskEvaluator` aplica ese intent con `EvaluationFiles.prepareUserlandWrites`: `normalizeTaskPath`, límites de artefacto, luego `session.writeFile`. El verifier lee bytes de la sesión.
- En modalidad texto no hay sesión: el tool no entra en la lista; una llamada se deniega.
- `../`, rutas absolutas, payloads que no son `writes`, o tools no admitidos: deny, sin `writeFile`.
- `process` / `network` / `admin` no se habilitan. Sin Docker extra ni ACL de SO.

## Verificación

```powershell
node node_modules/vitest/vitest.mjs run packages/alaira/userland/tests/evaluation-overlays.spec.ts packages/alaira/task-suite/tests/model-evaluation.spec.ts packages/alaira/self-improving/tests/host-start.spec.ts
```

**3 archivos / 38 pruebas / 2 omitidas (Docker)**, EXIT 0.

- Positivo: `stamp_ok` escribe `result.txt` en la sesión; el file-set verifier ve `OK`.
- Negativo: `../outside` no llama `writeFile`; texto omite workspace-write; tool no declarado deny; `process` sigue fuera; autoría `AUTHORING_BASE` intacta y manifests de candidato no quedan en el árbol de autoría.

- `tsc -b` userland, task-suite, self-improving: EXIT 0.
- Oxlint de archivos tocados: EXIT 0.
- Bundles: userland 48,80 kB; task-suite 128,01 kB total; self-improving 69,53 kB.
- Emparejamiento README EN/ZH: consistente.

## Límites

El hijo Node del handler no es confinamiento OS. Campañas host de archivos reales siguen necesitando Docker/`openSession` nativo; este slice usa la sesión in-memory ya existente en task-suite. C0–C7 y G1–G4 abiertas.
