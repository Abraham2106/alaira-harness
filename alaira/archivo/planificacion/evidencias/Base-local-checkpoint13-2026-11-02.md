# Checkpoint 13 — parámetros de payload para perfiles nativos

Se añadió un evento de observación process-local en el servicio LLM, sin cambiar agent-loop ni persistencia de sesiones. PI observa el payload preparado después de preservar el límite explícito de Harness. Expone identidad provider/model/session/purpose, números presentes de generación y nombre/huella SHA256 de schemas wire. No emite prompts, respuestas, descripciones, argumentos, headers, credenciales ni rutas. No agrega llamadas de red ni telemetría.

LocalMetrics lo consume solo para petición running de la misma sesión/modelo/proveedor; excluye purposes auxiliares. dispatch es snapshot clonado en la última petición, con el mismo límite de retención existente. Parámetros que no están presentes se mantienen desconocidos. No se presentan como readback nativo. La huella usa herramientas transformadas a wire, distinta del manifiesto de entrada del perfil llama.cpp existente.

Ran: tsc -b LLM/PI/host exit0, comprobación incremental PI posterior exit0. Bundles PI/host recompilados. Sin suites de tests. No nueva inferencia real para este evento en este incremento; pendiente observar dispatch y usarlo para guardar/restaurar perfil Ollama. No acreditar perfiles nativos por este paso ni sustituir el objetivo original por un preset de configuración.
