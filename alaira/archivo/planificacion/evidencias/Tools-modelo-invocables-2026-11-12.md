# Tools userland invocables por el modelo — 2026-11-12

Estado: avance local del goal activo. G1–G4 abiertas; sin commit ni push.

## Qué ya era cierto

- `openIsolatedEvaluationOverlays` prechequeaba tools y no las ponía en la lista del modelo.
- `ModelTaskEvaluator` sustituía las declaraciones del request por `run_isolated` (texto) o `read_file`/`write_file` (archivos).
- No hay ACL de SO ni Docker extra para handlers userland; el preflight ya spawnea un hijo Node en el directorio del tool.

## Cambio honesto (no teatral)

- Tras preflight, un tool `read-only` con `handler` + `description` en el snapshot candidato entra en `overlay.callableTools` (digest del `manifest.json`).
- El host lo pasa a `evaluate(..., { userlandTools })`. El modelo ve el schema; la invocación es hijo Node en el snapshot (JSON stdin/stdout), env mínimo, timeout, sin Docker extra y sin el árbol de autoría.
- Fuera de la lista (fail-closed, invariante restante):
  - `workspace-write`: no se compone con la sesión `EvaluationFiles` / contenedor de tarea.
  - `process` / `network` / `admin`: no hay confinamiento OS ni composición segura con `run_isolated`.
  - Manifest sin handler, o preflight fallido: no abre overlays / no es callable.
  - Nombres reservados `run_isolated` / `read_file` / `write_file`.

No se inventó ACL de SO. El hijo Node no es Progent. Fixture model only.

## Verificación

```powershell
node node_modules/vitest/vitest.mjs run packages/alaira/userland/tests/evaluation-overlays.spec.ts packages/alaira/task-suite/tests/model-evaluation.spec.ts packages/alaira/self-improving/tests/host-start.spec.ts
```

**3 archivos / 37 pruebas / 2 omitidas (Docker)**, EXIT 0.

- Positivo: `format_token` admitido se invoca; held-in meanP 0→1 con modelo fixture.
- Negativo: tool `process` no entra en la lista (meanP 0); nombre no declarado se deniega; preflight fallido; autoría `userland/prompts/base.txt` intacta y el manifest del candidato no queda en el árbol de autoría.

- `tsc -b` userland, task-suite, self-improving: EXIT 0.
- Oxlint de archivos tocados: EXIT 0.
- Bundles: userland 48,71 kB; task-suite 124,80 kB total; self-improving 69,53 kB.
- Emparejamiento README EN/ZH de los tres paquetes: consistente.

## Límites / siguiente

No es OS confinement, GPU, modelo real ni C0–C7. C0–C7 y G1–G4 siguen abiertas.

MVP restante vs protocolo científico: ver tops de TASK-PLAN y GOAL-VIGENTE.
