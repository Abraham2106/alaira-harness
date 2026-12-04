# 27 — Proponente intercambiable

Estado: borrador; no existe interfaz de proponente ni ejecución aislada de candidatos.

## 1. Objetivo
- Aceptar un proponente local, API o CLI mediante un contrato común sin crear cuenta de servicio obligatoria.
- Limitar entrada a brief de tarea y material autorizado; limitar salida a patch candidato dentro de worktree efímero.
- Mantener separación absoluta entre proponer y verificar/promover.

## 2. Estado actual con fuentes y símbolos
- `packages/subagent/subagent-claude-code/` y `packages/subagent/subagent-codex/` son providers CLI de subagente; no constituyen el proponente self-improving intercambiable.
- Specs 15/16 describen contrato/adaptadores CLI pero no emisión de candidatos aislados.
- `packages/llm/llm-pi-ai/` y `packages/llm/llm-deepseek/` son drivers de modelo; el contrato de proponente aislado no existe en esos paquetes.
- Worktrees efímeros existen solo como plan en WBS v2, no como capacidad comprobada.

## 3. Alcance y exclusiones
- Definir adapter con solicitud, token/time budget, cancelación y salida estructurada (patch + explicación opcional).
- Soportar backend local/API/CLI conforme a contratos y licencias de 06, 15 y 16.
- Proponente no ejecuta evaluator, no firma marks, no accede a sealed y no cambia policy, splits, ledger ni rollback.
- Sin exigencia de cuenta nueva; usar credenciales existentes bajo controles del host, nunca inyectarlas a worktree.

## 4. Dependencias
- Requiere 06, 15, 16, 17 y ledger 24; consume perfil 18–21.
- Suite 22 y evaluator 25 deben poder aislar resultado independientemente del proponente.
- Worktree/fork durable y revisión de términos del proveedor son precondiciones pendientes.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: `ModelDriver` y `AgentDriver` se distinguen en 03; providers CLI operan como subagentes.
- Propuesto: `ProposerAdapter.propose(request, workspace, signal) -> CandidateArtifact` con metadata de adapter, exit/status, diff y hashes.
- Request incluye tarea, restricciones, perfil autorizado y archivos de contexto explícitos; ningún secret ni sealed data.
- CandidateArtifact no incluye capability de evaluación ni promoción; receptor valida diff con 17.

## 6. Flujo y estados
- Orquestador elige adapter ya configurado y crea worktree temporal limpio desde base aprobada.
- Materializa brief mínimo, monta permisos de lectura/escritura declarados y ejecuta propuesta con presupuesto.
- Finaliza procesos, congela diff y hashes; proponente pierde acceso antes de comenzar evaluación/verificación.
- Estados: `created`, `proposing`, `candidate-ready`, `empty`, `failed`, `cancelled`, `quarantined`.
- Una salida inválida o ausencia de diff no se convierte en candidato aceptable.

## 7. Seguridad y recursos
- Aislar procesos, home/config, red, filesystem y environment; secretos quedan fuera del proceso salvo API host proxy autorizado.
- Validar rutas y side effects con 17; no confiar en diff Git porque subprocesses pueden alterar archivos no rastreados o externos.
- Aplicar límites de tokens, tiempo, CPU, RAM, disco, procesos, red y tamaño de patch.
- Capturar solo stdout/stderr permitido y redactado; no registrar prompt privado ni credenciales.

## 8. Persistencia y compatibilidad
- Persistir adapter/version, configuración no secreta, digest de brief, base commit, diff y hashes en ledger 24.
- Worktree es efímero; artefacto candidato se conserva en almacenamiento aislado por retención definida, no en home del usuario.
- Cambios de protocolo/version generan adapter revision nueva; no reinterpretar candidatos pasados.
- No escribir sobre carpeta principal ni worktrees de desarrollo existentes.

## 9. Fallos, cancelación y recuperación
- Cancelación propaga a proceso/driver, espera terminación y luego revoca montaje; proceso que no termina va a cuarentena.
- Crash durante propuesta deja ronda incompleta y worktree no reutilizable hasta inspección/limpieza.
- Si CLI externo produce efectos externos o red no declarados, marca fallo y detiene adapter; no ignorar fuera-manifiesto.
- Reintento crea nuevo workspace/ronda idempotente y no comparte estado mutable del anterior.

## 10. Aceptación positiva y negativa
- Positiva: dos adapters distintos producen CandidateArtifact equivalente y pasan el mismo validador aislado.
- Negativa: adapter intenta leer sealed, tocar fuera del worktree o acceder a credenciales queda bloqueado y registrado.
- Negativa: patch que toca superficies prohibidas se rechaza aunque el proponente explique que es necesario.
- Negativa: adapter no puede llamar evaluator, escribir marks ni activar puntero.

## 11. Verificación y rollback
- Probar local/API/CLI con fake y al menos un adapter real autorizado; el fake no es evidencia de compatibilidad real.
- Verificar aislamiento tras procesos descendientes, cancellation, red, archivos no rastreados y crash recovery.
- Rollback elimina/retiene worktree temporal según policy, descarta candidato y conserva evento sin secretos en ledger.
- Cuenta/licencia y runner final siguen dependencias reales; no se ha ejecutado ningún adapter.
