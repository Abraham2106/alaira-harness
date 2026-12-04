# 28 — Bucle self-harness

Estado: borrador de diseño. Flag `alaira.selfImproving.enabled = false` por defecto; ninguna etapa implementada.

## 1. Objetivo
- Orquestar cinco pasos durables: evaluate, mine, propose, validate y promote.
- Producir candidatos aceptados y rechazados con linaje auditable, cancelación y recuperación.
- Preservar control humano; el flag permanece apagado por defecto.

## 2. Estado actual con fuentes y símbolos
- `packages/jobs/jobs-local/README.md` especifica registros/buffers de jobs in-memory (aunque sus eventos de ciclo de vida se persisten); `packages/workflow/workflow/README.md` exige engine y lifecycle de run, sin journal de ronda reanudable.
- `AgentRegistry.resume` (`packages/core/agent/src/index.ts`) y `packages/session/session-persistence-jsonl/src/` reanudan/agregan datos de sesión; no son journal durable de experimento.
- Panel de linaje está planeado en spec 11/WP L7; este documento define solo integración propuesta, no panel nuevo.
- Specs 17–27 describen componentes faltantes; no existe bucle self-improving actualmente.

## 3. Alcance y exclusiones
- Orquestar 25 evaluador, minería aprobada de fallos, 27 proponente, validación 22–24 y regla/promoción 26.
- Apoyarse en WP11 para UI/panel; exponer estado/digest permitido sin filtrar datos sealed.
- No alterar policy, evaluator, splits, ledger, thresholds, executor o mecanismo de rollback desde el bucle.
- Fuera de alcance: autonomía en producción, activación automática de modelos/perfiles o modificación de kernel.

## 4. Dependencias
- Requiere 13 (runs durables), 17–27, tarea-suite confiable, worktree seguro y cerrar D1: HEAD `2b6f6945ab` es snapshot parcial y rollback/cierre durable siguen pendientes.
- La parte visual depende de spec 11/WP L7 y su dueño; aquí solo se especifica API/proyección mínima.
- G4 exige una ronda aceptada, otra rechazada, crash recovery y rollback; nada de ello está satisfecho.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: scheduler/jobs y sesiones parciales; no hay API unificada de ronda ni state machine durable.
- Propuesto: `RoundRun` persistente con plan/profile/baseline digests, step, attempt, cancellation token, budget y terminal result.
- Servicios separados: evaluator, miner, proposer, verifier, gate y pointer store; cada uno posee su autoridad mínima.
- API de panel devuelve lineage projection autorizada, estado, hashes visibles, métricas aprobadas y reason codes.

## 6. Flujo y estados
- `evaluate`: fija baseline, plan y métricas comparables; `mine`: extrae hipótesis de fallos permitidos, sin datos sealed.
- `propose`: crea worktree efímero; `validate`: ejecuta suite y splits aislados; `promote`: llama gate y requiere autorización requerida.
- Cada paso registra inicio/resultado antes de avanzar; transición reanudable es idempotente por run/step key.
- Estados `queued/running/yielded/cancelled/failed/candidate-rejected/candidate-accepted/promotion-pending/complete`.
- Usuario puede observar, cancelar o pausar/yield; reanudar exige validar versión de policy, worktree y presupuesto.

## 7. Seguridad y recursos
- Flag estático apagado al instalar y fail-closed si falta configuración; solo operador autorizado lo habilita.
- Worktrees efímeros en raíz dedicada con quotas, ACL, límite de vida y limpieza segura comprobada; candidatos aislados de repo principal.
- Cada step usa allowlist y credenciales segregadas; ninguna autoridad proviene de texto del modelo.
- Minería/proponente/userland no leen held-out detallado ni sealed; panel muestra solo proyecciones autorizadas.
- Aplicar límites globales por concurrencia, ronda, tiempo, disco, GPU y llamadas; respetar prioridad de usuario.

## 8. Persistencia y compatibilidad
- Run journal durable, eventos append-only en ledger 24 y snapshot de paso completado con hashes de inputs/outputs.
- Sellar versiones de evaluator, suite, splits, regla, perfil, adapter y manifiesto por ronda.
- No migrar silenciosamente estado de run con contratos incompatibles; marcar `needs-review` o reiniciar ronda nueva.
- Política de retención y privacidad controla outputs; secretos y contenido sealed no llegan al panel ni ledger general.

## 9. Fallos, cancelación y recuperación
- Cancelar/yield cierra child processes, detiene scheduler, revoca mounts y registra terminal state; no promueve en teardown.
- Crash recupera desde último step confirmado; resultado parcial se rehace o queda incompleto según idempotencia fijada.
- Worktree sin dueño/metadata válido va a cuarentena; no borrado recursivo de ruta no verificada.
- Error de evaluator/ledger/policy detiene todos los pasos dependientes y reporta estado incierto al usuario.
- Rollback se solicita al servicio 26 y queda como evento nuevo; bucle no muta puntero directamente.

## 10. Aceptación positiva y negativa
- Positiva: flag apagado bloquea start; habilitado explícitamente ejecuta ciclo durable completo con linaje permitido.
- Positiva: un candidato aceptado y otro rechazado terminan con razones y hashes; caída recupera sin duplicar promoción.
- Negativa: texto o patch del candidato no cambia policy, splits, evaluator, regla, ledger ni rollback.
- Negativa: sealed permanece inaccesible por proposer, miner, userland y panel; cancelación nunca deja promover.
- Negativa: tool o proceso con side effect externo/fuera de manifiesto detiene la ronda.

## 11. Verificación y rollback
- Prueba de integración con tarea-suite y verifiers confiables, dos resultados (pass/reject), reinicio/cancel/yield y puntero durable.
- Intentar escritura prohibida por rutas directas y tools/subprocess; rechazo debe ser observado en executor.
- Validar privacidad del panel contra referencias sealed y que no revela material al usuario/proponente sin autorización.
- Revertir a digest anterior mediante 26; comprobar journal/ledger después de crash. G4 y flag-off aún no validados.
