# WP2.3 — Reserva persistente de llama.cpp, 2026-11-07

Estado: implementación parcial de WP2.3/spec 13; G2 sigue abierta.

## Entrega concreta

NativeModelOwnership guarda una reserva cooperativa en dataDirectory/gpu-ownership.v1.sqlite (application_id 0x41474c4b, user_version 1). SQLite usa transacciones BEGIN IMMEDIATE, synchronous FULL y WAL. El almacenamiento abre de forma diferida, comprueba esquema propio y rechaza bases ajenas. No modifica formatos publicados de sesión.

Antes de crear un servidor GPU de llama.cpp, el lifecycle persiste un claim id/epoch. Una instancia distinta que comparte dataDirectory no puede obtenerlo mientras siga ocupado. Los dos slots de un mismo pool comparten dueño; liberar uno no libera el otro. La admisión desde libre incrementa el epoch y las reutilizaciones consultan el claim vigente.

Unload solo libera el claim después de terminate y waitForExit del mismo rango nativo obligatorio, que contiene el servidor y sus descendientes. Un fallo retiene propiedad y marca cuarentena; el estado público refleja error. Reintentar Unload con cierre confirmado libera la reserva. Si spawn falla sin devolver handle, se retiene el intento y Unload exige reconciliación, en vez de anunciar éxito.

Las cargas CPU explícitas no reservan GPU. No hay expiración ni takeover por PID. Cerrar la base no libera claims activos; conserva cuarentena. Solo se guardan UUID anónimos y epochs, sin conversaciones, rutas de modelos ni claves. No hay nuevas dependencias, pesos, cuentas o telemetría.

## Archivos

- packages/host/local-models/src/native-ownership.ts: transacciones, claims, fencing, cuarentena y cierre.
- src/llama-engine.ts: claim antes del spawn GPU, validación al reutilizar y liberar después del rango vacío.
- src/index.ts: un owner compartido por los slots y cierre después de los drivers.
- tests/native-ownership.spec.ts y fixtures/native-owner.mjs: exclusión por epoch/boot y competencia entre dos procesos independientes.
- tests/llama-engine.spec.ts: CPU, cierre incierto/reintento, estado en cuarentena y startup sin handle.
- README y guía de actualización vigente: alcance, formato y límites operativos.

## Evidencia

- Grupo final de las dos suites: 23/23 aprobados. La prueba multiproceso usa dos procesos Node reales sobre la misma SQLite, mantiene al ganador hasta que el otro informe bloqueo y comprueba una nueva admisión con epoch incrementado después de la liberación. No cuenta errores inesperados como bloqueo correcto.
- El provider nativo y la VRAM de un modelo real no son el objeto de esos fixtures: se simuló el servidor para probar el enlace lifecycle/reserva. No se presenta este resultado como benchmark ni baseline.
- Tipos del paquete y dependencias referenciadas: EXIT=0. Lint staged y diff-check aprobados; guía y pares registrados. No se ejecutó el agregado host ni se acredita una puerta de build global.
- Bundle definitivo aprobado: 294,82 kB, EXIT=0. Hooks normales aprobados, commit `b4aecd2d86`, sin push. El perfil cold no abre la SQLite y no certifica inferencia ni ownership cargado.
- Perfil web oficial con modelo sintético: cuatro drivers cold registrados, permisos allow/deny, auditoría y settings/rollback preservados; proceso finalizado y home eliminado. Evidencia `Ola2-reserva-llama-web-2026-11-07.json`.

## Límites que siguen abiertos

La reserva solo cubre actualmente servidores GPU llama.cpp de versiones participantes que comparten dataDirectory. Ollama, QVAC y LM Studio todavía no entran por esta reserva; las versiones anteriores y otros homes tampoco se coordinan. La prioridad de usuario existente es in-memory; no hay cola GPU durable entre procesos.

La reserva conserva el bloqueo después de un crash, pero aún no implementa reconciliación nativa de un dueño desaparecido ni takeover. No se libera por timeout, cierre de conexión o borrado de registros. No se han agregado identidad de proceso persistida, checkpoint de ejecución de agentes ni replay de herramientas. Faltan esas partes y una prueba GPU real bajo el ownership nuevo antes de acreditar WP2.3/G2.

El Harness del usuario no se reinició. La instancia visible anterior no participa todavía en esta versión; la validación usa homes y puertos temporales, sin competir por GPU.

## Reversión

Revertir el wiring y módulo de este incremento conservando la base existente y sus claims. No borrar ni resetear una reserva activa/cuarentenada para forzar acceso. Las versiones que no entienden este formato no están autorizadas a reclamarlo. Descargar modelos y cerrar instancias previas antes de alternar versiones.

Pendiente UI identificado: el control compacto actual ofrece Unload en ready/sleeping; hay que mantener disponible la acción de limpieza también en error. Este incremento prueba el reintento de la API, no acredita aún ese recorrido visual.

Actualización 2026-11-07, 115128581d: la acción Unload en error ya está implementada y probada en el controlador/DOM. La revisión visual sigue pendiente. Ver WP2.1-Unload-error-2026-11-07.md.
