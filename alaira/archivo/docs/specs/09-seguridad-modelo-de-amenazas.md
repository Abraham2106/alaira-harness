# 09 — Seguridad y modelo de amenazas

Estado: borrador de preparación; requiere revisión coordinada con policy y Remote Control.

Actualización de ejecución 2026-11-03: auditoría SQLite, ToolPolicy, carrier Tailscale opt-in y leases de sesión están implementados; ver Checkpoint-W1-authority-2026-11-03.md y TASK-PLAN. Las inspecciones fijadas a 2b6f6945ab abajo son históricas. No se acredita confinamiento OS, Gateway de producto/tailnet, quiescencia total de Agents al revocar ni G1; estos residuales conservan responsable principal y siguiente acción explícita.

## 1. Objetivo

Enumerar activos, fronteras y amenazas relevantes para harness local, drivers remotos y futuras evaluaciones.
Asignar controles comprobables a cada amenaza antes de declarar G1 o activar superficies nuevas.
Usar confinamiento real, permisos mínimos y evidencia negativa; no simular que la red está protegida.

## 2. Estado actual con archivos/símbolos verificados

Inspección directa 2026-11-03: HEAD `2b6f6945ab`, WP-0.1 parcial con status tracked/untracked pendientes.
`00-estado-actual.md` documenta home `danger-full-access`, telemetría desactivada por home y D4/D5.
`deepseek-harness/packages/host/webserver/src/index.ts` rechaza host wildcard y acepta dirección concreta.
`deepseek-harness/packages/api/remote-access/src/index.ts` implementa RBAC de peers; Tailscale integration está marcada FALTA.
`deepseek-harness/packages/core/tools` tiene pipeline; `packages/interaction/user-approval` y `packages/interaction/permission-presets` son seams actuales.
La auditoría Alaira de acciones remotas falta según TASK-PLAN/diagnóstico; no se verificó un writer integrado.
WBS fija uso de homes aislados, lock GPU y ningún secret en repo; G0/G1 no acreditadas.

## 3. Alcance y exclusiones

Incluye threat model de usuario local, peer remoto, modelo, tool, CLI externo, fixture y proponente futuro.
Excluye prometer protección contra administrador local malicioso o vulnerabilidad del OS fuera del producto.
No cambiar policy/ACL aquí ni habilitar loop de self-improving; flag permanece apagado por diseño del WBS.

## 4. Dependencias

Depende de 07 policy, 08 auditoría, 10 Remote Control y 03/04 contratos.
Amenazas de CLIs se concretan con specs 15/16; evaluación, proponente y compuerta con 22–28.
Todas las capas comparten requerimiento de base rastreable y aislamiento de G0/G1.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: sandbox, permission presets, tool approval, webserver bind concreto y RBAC de peers.
Propuesta: tabla amenaza → activo → frontera → precondición → control → prueba negativa → residual/owner.
Activos: credenciales, sesiones, archivos workspace, modelos, control GPU, policy, ledger y revisión activa futura.
Controles deben nombrar implementación real y evidencia; “trusted” label no reemplaza identidad o aislamiento.
No asumir que `sandbox-windows-acl` bloquea red: ese efecto requiere prueba concreta del límite de red.

## 6. Flujo y estados

Identificar actor y origen al entrar; authn/ACL preceden resolución de sesión y herramientas.
Evaluar policy/capability antes de side effect; approval se vincula a acción exacta y caduca.
Aplicar confinamiento de proceso/archivo/red cuya eficacia esté demostrada y emitir auditoría; cerrar y limpiar recursos al finalizar.
Red-team negativo demuestra denegación desde cliente no confiable, no solo que UI esconde botón.

## 7. Seguridad y recursos

Amenazas: token robado, bind accidental público, replay, elevación por policy heredada, inyección prompt/tool.
Amenazas: filtración por logs, CLI con acceso workspace excesivo, reward hacking y escritura a superficie prohibida.
Mitigaciones: IP específica, token rotado, ACL, aprobación, sandbox técnico, secret redaction, audit append-only.
Para eval/proponentes: worktree desechable, sin secretos/GPU por defecto, outputs no confiables hasta verificación.

## 8. Persistencia y compatibilidad

Persistir solo eventos necesarios para reconstruir decisiones; no volcar prompt/cuerpo como auditoría.
Cambios de schema/ACL versionados con migración y default restrictivo para datos antiguos/desconocidos.
Retención/export siguen política explícita; telemetría permanece OFF en perfiles usados para smoke.

## 9. Fallos, cancelación y recuperación

Auth/ACL/policy/auditoría fallida detiene operación sensible por default.
Cancelación de proceso no elimina evidencia de decisión ni confunde resultado incompleto con éxito.
Compromiso sospechado permite revocar token, cerrar listener y preservar ledger/evidencia privada sanitizada.
Recuperación no promueve candidato ni restaura permisos elevados automáticamente.

## 10. Aceptación positiva y negativa

Positiva: cada amenaza tiene owner, control técnicamente aplicado y prueba adversarial enlazada.
Positiva: remoto y evaluación no heredan full access; acceso público inesperado y fuga de secretos fallan.
Positiva: pruebas corren con confinamiento real de OS/host y registran limitaciones restantes.
Negativa: rechazar tests solo de UI/mock, red Tailscale fingida o auditoría con payload secreto.
Negativa: no declarar “seguro” globalmente si existen amenazas residuales sin owner o aceptación.

## 11. Verificación y rollback

Revisar tabla junto a owners 07/08/10 y mantener estado de G1 explícito.
No se hizo pentest, conexión Tailscale ni inspección de credenciales; esta spec no es validación de seguridad.
Rollback: revertir controles experimentales propios manteniendo el default más restrictivo y datos intactos.
