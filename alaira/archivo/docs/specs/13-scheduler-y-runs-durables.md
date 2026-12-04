# 13 — Scheduler y runs durables

Actualización 2026-11-07, b4aecd2d86: reserva SQLite/CAS integrada para servidores GPU llama.cpp, claims por slot, epoch al adquirir desde libre y cuarentena tras cleanup incierto. 23 casos focalizados incluyen competencia multiproceso; no acredita GPU real ni los demás motores. Ver ../../planificacion/evidencias/WP2.3-reserva-llama-2026-11-07.md. Reconciliación de crashes, cola durable y UI de limpieza en error siguen pendientes; WP2.3/G2 abiertas.

Actualización 2026-11-06, f462bfd25c: llama.cpp exige requireOwnedRange antes de spawn; fallback y SSH no satisfacen el requisito. Tipos de los paquetes, casos focalizados y composición web documentados en ../../planificacion/evidencias/WP2.3-rango-estricto-2026-11-06.md. La reserva GPU durable sigue pendiente; WP2.3/G2 abiertas.

Actualización 2026-11-06: llama.cpp usa el subprocess montado y espera su rango con waitForExit, conservando propiedad ante fallo. La fuerza del rango depende del provider; no acredita reserva GPU durable ni contención nativa. Ver ../../planificacion/evidencias/WP2.3-proceso-administrado-2026-11-06.md.

Actualización 2026-11-05: implementación parcial CPU en task-suite/src/runs.ts, con SQLite/CAS, exclusión, cuota y cuarentena. No hay takeover automático ni GPU ownership; no declarar WP2.3 completo. Ver ../../planificacion/evidencias/Ola1-Docker-Ola2-runs-2026-11-05.md.


Estado: borrador de preparación; depende de G0/G1. No acredita ejecución durable implementada.

Actualización 2026-11-06, commit 32e2093e94: LocalEngineScheduler implementa prioridad user/background con aging y promoción de preparación pendiente, conectado a ChatResidency y los motores. Es in-memory y no acredita ownership GPU durable. Ver [evidencia](../../planificacion/evidencias/WP2.3-prioridad-cola-local-2026-11-06.md). G2 sigue abierta; la reserva CPU anterior no se presenta como reserva GPU.

## 1. Objetivo
Permitir tareas largas recuperables y coordinar solicitudes que compiten por GPU, preservando prioridad del usuario, trazabilidad y exclusión mutua.
Una run representa una intención y su estado verificable; no convierte cualquier proceso en reanudable.
El usuario puede inspeccionar por qué una run espera un recurso antes de solicitar cancelación.
Las tareas recurrentes de `schedule` y las runs de evaluación conservan identidades distintas.

## 2. Estado actual (archivos/símbolos verificados)
- `packages/core/agent/src/index.ts`: `AgentRegistry.resume` restaura una sesión/agente.
- `packages/session/session-persistence-jsonl/src/lease.ts`: `SessionWriteLease` usa bloqueo kernel ligado a la vida del handle, no expiry; es exclusión de escritura de sesión, no fencing de run/GPU.
- `packages/session/session-persistence-jsonl/src/generation.ts` administra generaciones de artefactos de sesión, no un scheduler de tareas idempotentes.
- `packages/jobs/jobs-local/src/index.ts`: `LocalJobRegistry` declara un registro in-memory.
- `packages/host/local-models/src/llama-adapter.ts`: `control()`/`controlStream()` serializan actividad local en el adapter; no una cola común/GPU durable.
- `packages/schedule/schedule/src/index.ts`/`runtime.ts` y `packages/goal/goal/src/index.ts`: Schedule y Goal almacenan/appendan tareas/cambios de sesión, no ownership de un motor GPU.
- Los paquetes existentes no exponen CAS para un owner epoch ni una señal común de cierre nativo del motor.
- No equiparar `AgentRegistry.resume` con la recuperación de un proceso externo muerto.

## 3. Alcance/exclusiones
Definir registro durable de runs, estados, recuperación, cola GPU y prioridad. Excluir matar una ejecución activa por preferencia de cola, garantía exactly-once para herramientas externas, y cambios al formato publicado de sesión sin revisión de compatibilidad.
El primer incremento debe delimitar operaciones que admiten checkpoint y declarar el resto no recuperable.
Persistir una run no significa preservar estado privado del proceso hijo.
Separar reintento de reanudación y contar ambos de forma explícita.

## 4. Dependencias
Requiere contratos G0 para drivers/cancelación y G1 para policy/auditoría. Coordinar con 05 (serialización del driver local) y 08 (registro de auditoría); mantener revisión de formatos conforme a `docs/session-format-status.md`.
No asignar lanes hasta que los owners confirmen el recurso único y la semántica de cancelación de cada driver.
Revisar el almacenamiento elegido y su locking en Windows antes de fijar el esquema.
Mantener configuración del scheduler separada de las preferencias de chat local.

## 5. Modelo/interfaces propuestas vs existentes
Existente: eventos de sesión, `SessionWriteLease` y `AgentRegistry.resume`. Propuesta: `RunRecord` durable con id, tarea, origen, estado, intentos, recurso requerido y referencia de sesión. Cada adquisición/takeover incrementa `ownerEpoch` mediante compare-and-swap (CAS) durable. Toda mutación de estado y solicitud de efecto verifica epoch/fencing; un owner obsoleto no escribe ni inicia trabajo.
No usar expiración de lease como permiso de takeover: PID puede reciclarse y un proceso pausado puede despertar después. Guardar identidad de proceso verificable (PID más hora de creación/handle o equivalente del provider), pero no tratar PID como fencing.
Para GPU, CAS/epoch no detiene un proceso nativo viejo: un nuevo owner no adquiere hasta confirmar que el árbol propio terminó y el motor reporta descarga/ausencia. Sin ambas confirmaciones, recurso `quarantined`, nunca libre por timeout o expiración.
La identidad de run no reutiliza id de sesión ni id de proceso; conservar epoch, timestamp y causa en cada transición. Efectos de tools requieren idempotencia propia o reconciliación; no prometer exactly-once.
Resolver con contrato 03 si los epochs se incluyen en eventos persistidos y en cada solicitud de tool que pueda causar efecto.
El compare-and-swap protege tanto el incremento como la verificación del epoch vigente al aplicar transiciones.

## 6. Flujo/estados
Propuesta de estados: queued → acquiring → running → checkpointed/waiting → completed/failed/cancelled/needs_reconciliation/quarantined. Recuperar por CAS de epoch y checkpoint válido; no permitir takeovers simultáneos ni eventos de epoch anterior. Cola GPU mantiene una activa; prioridad del usuario ordena pendientes sin matar activa. Aplicar aging acotado para evitar hambre.
Separar reserva, arranque, ejecución, descarga y liberación. Liberar GPU requiere árbol propio vacío y confirmación del motor; timeout nunca suelta un motor nativo que podría seguir activo.
Reportar causa de espera. No reservar GPU antes de ejecutar, ni marcar recurso libre por vencimiento de lock.

## 7. Seguridad/recursos
Cada run mantiene policy/origen y límites de tiempo, memoria e intentos; reanudación vuelve a autorizar antes de ejecutar. Un worker no hereda credenciales no declaradas. GPU requiere ownership vigente.
Cancelación define deadline y grace positivos, finitos y acotados; propaga AbortSignal al `SubprocessHandle` propio, llama `terminate()` tras grace y espera `waitForExit()` del mismo rango. El provider debe describir/observar ese rango; si no puede, queda en cuarentena. No matar por nombre/PID global ni terminar procesos de otras runs.
Si no confirma rango vacío o descarga nativa, retener `quarantined`, bloquear siguiente carga e informar. Epoch nuevo invalida escritores antiguos, pero no demuestra que el motor antiguo cesó.
No compartir locks entre homes sin owner explícito ni usar prioridad del modelo como sustituto de prioridad del usuario.

## 8. Persistencia/compatibilidad
Registro append-only o transaccional con versión explícita y CAS atómico de epoch/estado. No simular fencing con JSON read-modify-write sin exclusión durable. No reescribir sesiones publicadas ni borrar referencias activas.
Guardar checkpoints como referencias duraderas con checksum sin duplicar transcript. Vincular run, epoch y proceso lanzado por el seam; conservar resumen de runs terminales con retención acotada.

## 9. Fallos/cancelación/recuperación
Cancelación queued elimina reserva; run activa define deadline/grace y termina solo rango propio identificado. Caída marca resultado incierto y no reejecuta tools con efectos externos.
Expiry solo indica posible owner stale, nunca autoridad de takeover. PID reciclado, owner pausado y takeovers simultáneos deben fallar cerrados; epoch anterior no renueva ownership ni publica efectos.
Si no se confirma unload/ausencia, conservar `quarantined` aunque expire deadline. Reconciliar outputs previos; acción manual si el efecto externo no se puede inspeccionar.
El proceso viejo conserva un canal para detectar epoch obsoleto y terminar; un channel timeout no autoriza takeover de GPU.

## 10. Aceptación positiva/negativa
Positiva: CAS asigna un único epoch válido tras reinicio; usuario adelanta cola pendiente con aging. Negativa: PID reciclado, takeover concurrente, proceso antiguo que despierta con epoch obsoleto, cancel sin rango vacío, unload incierto o lock expirado nunca liberan GPU.
Probar que owner viejo no reanuda/escribe tras fencing. Distinguir `failed`, `needs_reconciliation` y `quarantined`; cubrir inanición y prioridad de usuario sin matar activa.

## 11. Verificación/rollback
Plan futuro: caída por transición, CAS multi-proceso, epoch stale, PID reuse, doble takeover, cancel/deadline y unload no confirmado. Dobles prueban estados, no aislamiento nativo.
Para declarar GPU listo se requiere provider real con rango de terminación observado y prueba live bajo lock. `SessionWriteLease` de sesión no es fencing de run sin contrato adicional.
La migración del registro durable rechaza epoch que retrocede, transición incompatible y owner duplicado.
Rollback conserva runs, incrementa epoch y bloquea versiones no soportadas; no libera recurso en cuarentena. No se ejecutaron tests/motores al redactar.
