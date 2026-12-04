# Overlays no-prompt en evaluación aislada — 2026-11-12

Estado: avance local del goal activo. G1–G4 abiertas; sin commit ni push.

## Qué llegaba al modelo

La evaluación aislada ya materializaba un snapshot por perfil. `withProfileRequest` solo inyectaba `userland/prompts/*` y rechazaba cualquier otro artefacto. `loadUserlandOverlays` sabía registrar skills; tools/guards/verifiers existían como APIs aparte y no entraban al executor. El mediador de tareas sigue sustituyendo las herramientas del request por `run_isolated` o herramientas de archivos.

## Integración honesta

`openIsolatedEvaluationOverlays` consume el snapshot declarado:

- Prompts y skills (manifiesto + `.md`/`.txt`) forman el texto de sistema. Eso cambia la entrada del modelo.
- Tools: preflight del self-test en el snapshot. No se añaden al esquema de herramientas del modelo.
- Guards: solo `agent/pre-step`, con identidad de overlay (digest de perfil, superficies, digests de skill). Un `deny` aborta. Otros hooks se rechazan.
- Verifiers: opinión auxiliar con `{ profileDigest, surfaces }`. `disputes` aborta. No hay held-out/sealed ni autoridad de marca.

Rutas inválidas (`userland/skills/unwired.json`, prefijos desconocidos) siguen fail-closed. Cada candidato parte de la misma base; el puntero activo y los archivos de autoría no se contaminan.

## Verificación

- `tsc -b` userland y self-improving: código 0.
- Vitest: `evaluation-overlays.spec.ts` (4) + `host-start.spec.ts` (6) = **10/10**. Positivo: skill `SKILL_MARKER` pasa held-in; negativo: skill irrelevante no pasa; layout inválido, tool rota, guard deny, verifier dispute.
- Bundles: userland 42,41 kB; self-improving 66,17 kB (userland recompilado tras el arreglo de lint).
- Oxlint de los archivos tocados: código 0. Emparejamiento bilingüe de README userland y self-improving: consistente.
- Fixture/jsdom. Sin campañas pagas ni GPU.

## Límites

Las tools userland no son invocables por el modelo. Guards post-execute y confinamiento OS/Docker extra no se fingieron. No es validación científica ni `build:check` agregado.
