# Fase 0 — Preparación

## PE-0.1 — Worktree y documentación

**Objetivo.** Partir del estado actual sin alterar el checkout principal.
**Leer.** 00 §3 a §5.
**Pasos.**
1. Confirmar que el dueño autorizó crear `evals/base`, `evals/product` y `C:\ah\wt\alaira-evals`. Si ya existen, inspeccionar y no recrear.
2. Ejecutar la receta de 00 §4.
3. Copiar a `ESTADO.md` las cifras reales de `npm run check` y el hash de `evals/base`.
4. Confirmar los documentos dentro del worktree.

**Aceptación.**
- [ ] `checkout principal intacto`.
- [ ] `git log --oneline -2` muestra la instantánea y el commit de documentación.
- [ ] `src/hosts/dsh-sdk/profile-patch.ts` existe en el worktree; `bash.exe.stackdump` no.
- [ ] 0 fallos.

**No hacer.** Confirmar, limpiar o mover nada en el checkout principal.
**Commit.** `docs(evals): product evaluation suite and work breakdown`
