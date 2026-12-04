# Checkpoint 18 — restricciones y reinicio de perfil

## Observación real

Primer intento de restore con servidor detenido falló al inicializar el runner CUDA, antes de restaurar: se conserva Profile-guard-first-attempt-2026-11-02.json. No se atribuye a configuración del perfil. Se añadió un reintento máximo al load para el texto exacto CUDA error: shared object initialization failed y solo si /api/ps confirma ausencia del modelo; nunca OOM/otras causas ni cambio a CPU/AMD. Misma política GPU y cola de control. Tipos host y bundle272.11kB exit0. No se instrumentó si el reintento interno se ejercitó en la observación posterior: queda implementación revisada, no prueba de esa rama específica.

Profile-guard-phase1-2026-11-02.json: serverWasStoppedtrue; restore inició el motor instalado, cargó el manifiesto/version/GPU/contexto esperado y aplicó binding. Se cambió temperatura0.3→0.8 y se envió petición. Resultado failed/error en132.402ms, firstOutputnull y outputTokens0; metadata dispatch permite comprobar el valor distinto. Enforce ocurre en onPayload antes del transporte de generación. Se restauraron defaults y se ejecutó Unload sin quitar binding; servidor propio cerrado.

Profile-guard-phase2-2026-11-02.json tras reinicio real del host: mismo activeProfile, tres perfiles persistidos, chat unloaded/canSendfalse y Ollama detenido. Consulta no cargó pesos ni inició servidor. Instancia aislada se cerró después.

## Revisión visual y entrega

Se revalidó Computer Use con el inventario autorizado. Navegadores: Local browser use is disabled in Work settings. No se eludió mediante Firefox nativo ni herramientas alternativas. No hay nueva evidencia visual de los editores. Skill usada computer-use; catálogo apuntaba a versión antigua ausente y se leyó la versión instalada26.1027.51404. Sin acciones UI de configuración del sistema ni cambios en Work settings.

Build global integrado iniciado después del último cambio de código: handle88418, logs .runtime/foundation-final-artifacts.log y foundation-final-check.log. Recuperar ese handle, no repetir por demora. Último estado vivo: addon y host compiler aprobados, Host bundle en curso. Aún no es resultado final. Sin suites de tests.
