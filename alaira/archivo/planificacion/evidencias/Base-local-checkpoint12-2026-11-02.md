# Checkpoint 12 — editor Ollama integrado

El formulario existente LocalConfigurationPanel admite Ollama por el recurso de configuración existente. Ofrece maxTokens/temperature/topP, sin controles de carga/cache/thinking que la ruta nativa no acepta. Identidad de sesión/proveedor/modelo protege el rendering ante respuestas anteriores. Defaults vacíos siguen usando proveedor. Presenta política de contexto y lectura aplicada del contexto por separado; generación nativa aplicada sigue explícitamente no disponible. Guardar usa la ruta autenticada de checkpoint11 y no necesita recargar pesos.

Host normaliza respuesta Ollama al contrato común: modelo, fingerprint por digest/defaults, contexto de política y defaults solicitados. applied solo existe si /api/ps confirma ready y contexto nativo. No atribuye a parámetros de generación una confirmación inexistente. DTO UI admite applied sin maxTokens y cacheType null para no inventarlos.

Ran: tipos host/UI exit0; bundles host262.79kB y UI363.84kB exit0. Sin suites de tests. La persistencia API fue observada en checkpoint11; en este incremento no hay nueva captura/click del formulario ni inferencia con estos ajustes. Revisión visual permanece pendiente.

Skipped: React Doctor changed con npx fue rechazado por revisión automática: posible envío externo de código/metadatos sin autorización específica. No se reintentó ni se usó otra vía para eludirlo. Los checks locales de tipos y bundles sí terminaron. No trasladar 100/100 anterior a este incremento.

Pendiente: perfiles portables nativos Ollama, ajustes de carga por motor con soporte real, validación QVAC, Ornith, backend positivo LM Studio, revisión visual y comprobaciones globales finales posteriores a cambios. Objetivo activo.
