# Fase 8 — Cierre

## PE-8.1 — Declaraciones y README

**Leer.** 00 §5; `scripts/sync-types.mjs`; sección de tipos del README.
**Pasos.**
1. Generar declaraciones en un directorio temporal con las opciones de `deepseek-harness/tsconfig.alaira-core.json`, cambiando `rootDir`, `include` y `outDir` para apuntar al worktree.
2. Copiar a `types/` solo archivos nuevos de `evals`, `hosts/judge-loopback`, `launcher/eval-*`, y los modificados por esta rama (`hosts/dsh-sdk/evaluator.d.ts`, `launcher/main.d.ts` si cambia). Quitar la línea `sourceMappingURL` como hace `sync-types`.
3. `sync-types --check` ya fallaba en la base por 6 archivos. Informar qué diferencias quedan y demostrar que ninguna es de esta rama; no decir que pasa.
4. README: módulo `src/evals`, comandos, límites y enlace a esta suite.

**Aceptación.** Puerta en verde; importación de tipos desde un archivo temporal compila.
**Commit.** `docs(evals): publish declarations and usage`

## PE-8.2 — Medición real

**Leer.** 10 §5; 07 §7.
**Requiere.** OD-1, OD-5, OD-6; modelo, DSH y GPU autorizados. Sin ellos: `bloqueado`.
**Pasos.**
1. Anotar SHA-256 de pesos, motor, GPU, commit y versión de DSH, patches, perfil y tarifas con fecha.
2. Humano aprueba casos y política. No cambiar política después de ver `test`.
3. Smoke de una variante; revisar cada `infra_error`.
4. `dev`: diagnóstico y como máximo una modificación por iteración.
5. Calibrar si hay juez (M3).
6. Congelar perfil. Ejecutar `test` para todas las variantes con el **mismo** perfil, una vez.
7. Informe y selección; guardar resultado negativo si lo hay.
8. Regresión plantada (M5).

**Evidencia.** Configuración sin secretos, hashes, informe, duración, comandos, omisiones y límites. En un directorio elegido por el dueño; artefactos con texto no se confirman por defecto.
**No afirmar.** Mejora del ciclo RSI, generalización a otros modelos, ni éxito si el resultado es `provisional`.
**Commit.** `docs(evals): first measured product evaluation`
