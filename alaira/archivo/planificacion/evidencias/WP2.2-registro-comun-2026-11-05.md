# WP2.2 — Registro común de motores locales

Fecha: 5 de noviembre de 2026, Costa Rica. Base: f97b72de02. Implementación directa; sin subagentes. Estado: software integrado, validación nativa pendiente por motor.

## Cambio

- QVAC, Ollama y LM Studio se publican como ModelDriver junto con llama.cpp. LocalEngineRegistry recibe los mismos objetos para descubrimiento/generación. No se reemplazaron adaptadores, descargas, biblioteca ni el loop.
- RoutedModelDriver comparte el bridge que antes solo utilizaban APIs. Usa LlmRuntime y conserva middleware, admisión, auditoría, serialización y métricas existentes. ApiModelDriver mantiene su entrada como alias compatible.
- Rutas cruzadas y solicitudes ya canceladas fallan antes de dispatch. Se conservan el marcador de petición del loop y su congelación. Cierre síncrono de admisión, cancelación/join de iteradores, callback de liberación nativa una sola vez y fallo persistente de limpieza.
- El registro valida versión y rol incluso para proveedores JavaScript. La conformidad de éxito ahora rechaza finish aborted; una cancelación no acredita un driver correcto.
- El cierre local intenta liberar todos sus propietarios aun si uno falla. Se normalizaron callbacks void, catch unknown y un diagnóstico de importación que convertía objetos a texto inútil.

## Evidencia

- 30/30 comprobaciones focalizadas: bridge, registro, conformance existente, cancelación/deadline, rechazo de metadata inválida y cierre. Adaptadores sintéticos; no es evidencia de inferencia nativa.
- API OpenRouter: 4 casos seleccionados pasaron; 7 deliberadamente no ejecutados, incluido DeepSeek. La primera ejecución alcanzó el timeout de 5 s de composición mientras corría el generador; repetición aislada con límite de 15 s pasó. Respuestas HTTP sintéticas por loopback; sin cuenta, credencial real ni facturación.
- Perfil web real, home temporal: cuatro ModelDriver publicados; QVAC sin probe, LM Studio sin conexión y ningún motor gestionado arrancado. Autenticación 401, configuración válida/rechazo atómico, lectura real, denegación y SQLite/auditoría conservados. Cierre EXIT=0 y home eliminado. Reporte: Ola2-drivers-web-2026-11-05.json. La consulta completa también lee diagnóstico/hardware existente; no se afirma ausencia de procesos auxiliares de diagnóstico.
- Tipos agregados host: EXIT=0. Bundles coherentes de kernel-contracts 6,83 kB, api-drivers 7,44 kB y host/local-models 285,69 kB. Lint focalizado pasó. Pares de traducción y hooks normales aprobados. Commit local: 91e6bec1b5; sin push.

## Matriz honesta

| Motor | Publicación/contrato software | Inferencia nativa de esta revisión |
|---|---|---|
| llama.cpp | Registro y residencia conservados | Aceptación manual previa conservada; sin repetir smoke o atribuir mediciones antiguas |
| Ollama | Ruta común, middleware y dueño del ciclo de vida integrados | Pendiente. Ejecutable gestionado existente; puerto local sin servidor al inspeccionarlo |
| QVAC | Ruta común, backend CPU explícito y dueño nativo integrados | Pendiente. Un probe antiguo no se cuenta como respuesta ni como GPU |
| LM Studio | Ruta común y conexión opcional conservadas | Pendiente. No conectado durante esta comprobación; no se instaló ni arrancó |

Registrar un driver no acredita disponibilidad, formato, tool calling de cada modelo ni GPU. No se ejecutó DeepSeek, no hubo descargas de pesos, no se usó GPU en estas comprobaciones. RTX 2050 y telemetría/envíos apagados conservados. RC sigue aplazado. WP2.2/G2 no se declaran completos por esta entrega software.

## Rollback y siguiente paso

Revertir únicamente el commit de esta entrega y reconstruir juntos los tres paquetes afectados. No borrar hogares, perfiles, biblioteca, pesos ni sesiones: sus formatos y selecciones no cambiaron. Mantener la cola CPU aislada del commit anterior.

Siguiente: matriz de inferencia nativa bajo coordinación GPU y trabajo independiente de contexto userland/contrato CLI. UI de selección por roles y cola GPU durable todavía pendientes.
