# Fase 5 — Smoke y fusión

## PE-5.1 — Sujeto, smoke y recibo

**Leer.** 07 §2 a §4.
**Archivos.** `src/evals/subject.ts`, `smoke.ts`, `receipt.ts`; comandos `receipt` y `verify-receipt`; pruebas.
**Detalle.** `computeSubject(repo)` usa `execFile('git', [...])` y salida `-z`. El digest real sustituye el marcador de PE-3.3; un registro creado con `unbound` no emite recibo. `receipt` acepta `--confirmation-run <runId>`. `verify-receipt <archivo> --config <config>`.
**Pruebas.** Repositorio temporal: mismo sujeto tras commit no relacionado; un byte lo cambia; sucio y sin seguimiento rechazados; archivo ignorado dentro del sujeto rechazado (no entra en el digest pero puede afectar la ejecución); 9/10 pasa, 8/10 no, crítico no, infra no, pendiente no; confirmación con una sola oportunidad; recibo manipulado, viejo, del futuro (> 5 min), política draft y cada hash distinto. El recibo no contiene ids ni textos.
**Commit.** `feat(evals): content-bound smoke receipts`

## PE-5.2 — Comprobación previa a fusión

**Leer.** 07 §1, §5, §7.
**Archivos.** `scripts/pre-merge-check.mjs`, `test/evals/pre-merge.test.ts`, evidencia en `ESTADO.md`.
**Detalle.** Aceptar `--config` para pasar a `verify-receipt`. Resolver rutas desde la raíz de Git. `--base` se valida con `git rev-parse --verify --end-of-options <ref>^{commit}`.
**Pruebas.** Cambio de docs no exige recibo; cambio de perfil/casos/evaluador sí; renombrado y borrado también; ref que empieza por `-`; rutas con espacios; falta de recibo ⇒ 3; regresión plantada ⇒ 3. Inyectar el comando de A para no ejecutar toda la suite recursivamente en pruebas.
**Política draft en pruebas.** Fixture con política `approved` ficticia; no aprobar la real.
**Commit.** `feat(evals): block merges without a passing smoke receipt`

## PE-5.3 — Plantilla de CI

**Leer.** 07 §6.
**Archivos.** `docs/evals-producto/plantillas/check.yml` e `INSTRUCCIONES-CI.md`.
**Detalle.** Acciones con marcador `<SHA-VERIFICADO>`: la plantilla debe fallar si se copia sin completar. Explicar protección de rama, qué comprobaciones son obligatorias y cómo probar el bloqueo en un PR desechable. El archivo de configuración de verificación en CI no contiene rutas de Windows: documentar cómo se genera.
**Aceptación.** Plantilla revisada, **no activada**. Sin OD-3 queda N0; no decir que las fusiones remotas están bloqueadas.
**Commit.** `docs(evals): inactive CI template for merge gating`
