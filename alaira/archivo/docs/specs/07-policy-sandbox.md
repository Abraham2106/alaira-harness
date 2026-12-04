# 07 — Política y sandbox

Actualización 2026-11-05: backend Docker Linux para scripts CPU del host probado con controles de lectura/escritura/red/procesos. No concede autoridad a sesiones generales ni declara Windows ACL completo; RC sigue aplazado. Ver ../../planificacion/evidencias/Ola1-Docker-Ola2-runs-2026-11-05.md.

Actualización 2026-11-07: mediador explícito `ModelTaskEvaluator` integrado en e426aa9d4a; su única herramienta usa ese backend, auditando antes y después y revalidando autoridad tras el commit. Validación con modelo fixture, SQLite y contenedor reales; no baseline nativa ni admisión de Agents/CLI. Ver [evidencia](../../planificacion/evidencias/WP2.7-mediador-aislado-2026-11-07.md).


## Alcance vigente — 4 de noviembre de 2026

El usuario aceptó manualmente el funcionamiento del modelo local tras conversar y descargar/cargar el modelo. Esta aceptación no añade mediciones nuevas de VRAM ni benchmarks. La validación del proveedor DeepSeek oficial queda excluida por instrucción expresa; se conserva su código y la atribución MIT. RC permanece aplazado y desactivado. Para la entrega de ola 1 sin RC, los únicos pendientes son seguridad de evaluaciones y operación de auditoría; no reabrir los recorridos locales ya aceptados. Esto no cierra las olas 2–4 ni la G1 original.


Estado: implementación parcial opt-in en packages/alaira/tool-policy; activada en el perfil local con integración de herramientas y finalización esperada; distribución opt-in. Matriz lógica y leases host-only integrados con RC; WP1.3/G1 abiertas por confinamiento/proveedores nativos, barrera de cierre y validación de producto.

## 1. Objetivo

Aplicar policy según origen local, remoto o evaluación y por tool/capacidad solicitada.
Evitar que una sesión remota o de evaluación herede permisos locales `danger-full-access` con aprobación desactivada.
Mantener aislamiento técnico además de decisiones visibles de aprobación.

## 2. Estado actual con archivos/símbolos verificados

Actualización de autoridad sobre 7d7628176a: SessionAdmission/SessionAuthority valida kind/Peer/sesión y no restaura leases desde audit. Remoto exige ask para efectos; never upstream rechaza, no auto-aprueba; evaluación niega process/network/admin. Retirada/revocar cancela herramientas y solicita Agent.cancel, y agent/request impide continuar sin lease. Policy25, carrier10 y Loader1 comprobados con límites sintéticos explícitos; tipos/artefactos/docs pasados. No hay confinamiento OS demostrado ni barrera de Agent.whenIdle integrada al cierre RC; tools de producción remotas siguen denegadas. Ver evidencias/Checkpoint-W1-authority-2026-11-03.md. Las inspecciones siguientes conservan historia previa.

Actualización directa: se preservó laneL4 y se reutilizó tools.guard monotónico upstream. Hookapi-session/admit-prompt recibe invocationhost antes del Inbox; bindingsowner quedan en AuditSQLite. Toolsclasificadas pasan por auditoría/aprobación y revalidación final; origenausente nunca eslocal. Diezcasos reales pipeline, una composiciónYAML/Loader y ocho regresionesSessionController pasaron, además de tipos/lint/bundle. No son pruebas de transporteTailscale ni sandboxOS remoto. Ver Checkpoint-W1-policy-admission-2026-11-03.md para límites y pendientes; las referencias siguientes son históricas.

Inspección directa 2026-11-03: HEAD `2b6f6945ab`, WP-0.1 parcial con status tracked/untracked pendientes.
Fuentes actuales: `deepseek-harness/packages/sandbox/sandbox-windows-acl`, `packages/sandbox/sandbox-local`, `packages/interaction/permission-presets` y `packages/core/tools`.
`core/tools` aplica el pipeline `pre-execute → execute → post-execute`; el diagnóstico 00 registra ausencia de matriz Alaira por tool.
El preset del home observado es `danger-full-access` y `approval: never`; D5 lo marca deuda.
No se verificó una matriz declarativa Alaira por tool ni clasificación completa de clases peligrosas.
`core/tools` conserva registro/pipeline `pre-execute → execute → post-execute`; approval puede degradar a deny.

## 3. Alcance y exclusiones

Incluye policy declarativa por origen, clases de riesgo y decisión de allow/ask/deny.
Excluye usar origen como prueba de identidad, ampliar permisos para solucionar errores o afirmar confinamiento sin prueba del mecanismo.
No cambia el home personal ni el núcleo upstream dentro de esta spec.

## 4. Dependencias

Depende de contratos 03/04 y snapshot 01; seguridad 09 precisa amenazas y 10 consume remoto.
Lane L4 owns `sandbox/**` y `interaction/**`; cualquier cambio se coordina con su dueño.
Auditoría 08 debe registrar decisiones permitidas/negadas sin argumentos sensibles.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: `ctx.approval`, permission presets y hooks del pipeline de tools.
Propuesta: `SessionOrigin = local|remote|evaluation`; cada llamada recibe policy context no confiable por sí solo.
Propuesta: clases `read-only`, `workspace-write`, `network`, `process`, `admin` y mapping explícito por tool.
Propuesta: salida `allow|ask|deny` con reason code estable; origen remoto/eval usa mínimo privilegio.
Propuesta: policy combina capabilities, sandbox real, usuario y approval; ninguna regla concede por fallback.

## 6. Flujo y estados

Resolver origen al crear sesión desde autoridad del host, no desde campos editables por modelo.
Antes de ejecutar tool, clasificar recurso/efectos y evaluar matriz más sandbox efectivo.
`allow` registra decisión y ejecuta; `ask` espera aprobación contextual; `deny` no invoca body.
Después de approval revalidar que sesión, argumentos y policy version no cambiaron.

## 7. Seguridad y recursos

Remote y evaluation nunca reciben `danger-full-access` ni `approval: never` por herencia.
El control de filesystem/procesos/red debe verificarse en la operación concreta; un allow lógico no prueba confinamiento.
No afirmar que `sandbox-windows-acl` bloquee red salvo que una prueba específica demuestre ese efecto.
Las tools sensibles fallan cerrado si falta clasificación o policy service.
Auditar nombres de tool y reason code; redactar argumentos, contenido y secretos.

## 8. Persistencia y compatibilidad

Persistir versión/origen mínimo necesario en session events existentes solo tras revisar compatibilidad del formato.
Políticas nuevas versionadas; sesiones antiguas se interpretan con defaults conservadores explícitos.
No asumir lectura compatible si el evento nuevo es desconocido; seguir reglas de eventos ignorables del core.

## 9. Fallos, cancelación y recuperación

Policy service ausente, error o versión desconocida produce deny.
Cancelación de approval detiene llamada y se refleja separada de rechazo humano.
Si sandbox no pudo aplicarse, no ejecutar tool que depende de él; mostrar motivo y permitir recuperación segura.
Revalidar tras restart; no restaurar aprobación pending como autorización implícita.

## 10. Aceptación positiva y negativa

Positiva: tabla exhaustiva por origen/tool/efecto; remoto y evaluación tienen límites más restrictivos.
Positiva: pruebas confirman deny antes del body, ask no ejecuta hasta aprobación y revalida al continuar.
Positiva: sandbox efectivo medido independientemente de label/preset.
Negativa: rechazar herencia de full access, approval-never remoto, tool sin clase o permiso solo de UI.
Negativa: un fake o campo `origin=local` controlado por request no prueba policy real.

## 11. Verificación y rollback

Revisión del diff por L4, pruebas negativas de cada clase y lectura del sandbox efectivo.
La entrega local del 4 de noviembre acredita denegación antes del efecto, revocación tras el commit e integración con auditoría. El backend Docker CPU del 5 de noviembre acredita aislamiento de scripts explícitos del host. Son alcances distintos: no existe todavía un proveedor de admisión para sesiones generales de evaluación ni un mediador que conecte sus herramientas al contenedor. Mantener esas sesiones denegadas; no convertir la prueba del runner en una concesión de permisos del host. WP1.3/G1 original siguen abiertos por las integraciones y el alcance remoto pendientes, no por ausencia del ledger local.
Rollback: revertir solo policy/version propia y volver a modo restrictivo; preservar sesiones y registros.
