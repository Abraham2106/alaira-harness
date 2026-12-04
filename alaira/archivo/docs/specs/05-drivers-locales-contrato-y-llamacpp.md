# 05 — Drivers locales: contrato y llama.cpp

Estado: implementada e integrada en0d6e1b1193, validación local y smoke nativo pasados. G0 integrada168ba8b1a9/tagG0; G1 sigue abierta por APIs/policy/auditoría/RC.

## 1. Objetivo

Completar un contrato común para motores locales y mover coordinación fuera de `LlamaCppAdapter`.
Desacoplar `ChatResidency` de tipos llama.cpp sin cambiar comportamiento de Load/Unload aprobado.
Hacer que llama.cpp pase conformidad más una comprobación nativa con modelo ya existente.

## 2. Estado actual con archivos/símbolos verificados

Implementación directa: `engine-scheduler.ts` posee FIFO/control/stream. `ChatResidency` depende solo de `ChatEngines` y no contiene imports ni ramas por llama.cpp/Ollama/QVAC/LM Studio. `engine-registry.ts` coordina load/unload y exige confirmación antes de cambiar de motor; `llama-driver.ts` proyecta el pool/preparación existentes. Reglas de alias pertenecen al driver. Fallos/cargas se identifican por provider+modelo. Tipos, bundle y lint locales pasaron;19casos finales de registro/chats y17de transporte/conformidad pasaron. Smoke actualizado W1-registry-native-2026-11-03.json: contexto32768 nativo, RTX2050, Load/respuesta/Unload y VRAM453→3289→453MiB, sin carga por inventario y cierre limpio.

Las líneas de inspección que siguen son el punto de partida histórico, no el estado actual:

Inspección directa 2026-11-03: HEAD `2b6f6945ab`, WP-0.1 parcial con status tracked/untracked pendientes.
`deepseek-harness/packages/host/local-models/src/engine-registry.ts` define `LocalEngineDriver` y `LocalEngineRegistry`.
`deepseek-harness/packages/host/local-models/src/chat-residency.ts` aún recibe runtime/adapter llama.cpp concretos; `llama-pool.ts` expone lifecycle propio.
`deepseek-harness/packages/host/local-models/src/llama-engine.ts` tiene `LlamaCppLifecycle`; `llama-adapter.ts` implementa streaming `LlmAdapter`.
`00-estado-actual.md` registra D2/D3; se contrastó con los fuentes actuales arriba.
Existe evidencia manual de RTX 2050 en `planificacion/evidencias/`; no acredita la nueva conformidad.

## 3. Alcance y exclusiones

Incluye `LocalEngineDriver`, registry, ciclo de vida y scheduler común fuera del adapter llama.cpp.
Incluye readback nativo distinguible de “desconocido”, serialización de load/unload y un solo motor activo por política.
Excluye implementar QVAC/Ollama/LM Studio aquí, descarga de pesos y cambios core; no fijar motor a AMD ni afirmar aceleración no medida.
No convertir status inferido/configurado en confirmación del proceso nativo.

## 4. Dependencias

Depende de 01, contratos 03, suite 04 y G0; idealmente alineado con integración 0.1 real.
05 es la base de drivers locales adicionales y parte de context/scheduler posteriores.
Requiere aceptar cómo owner libera proceso y runtime tras timeout, cancelación y unload concurrente.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: registry mínimo por provider ofrece operaciones del motor; `LlamaCppLifecycle` posee recursos nativos.
Propuesta: capacidades tipadas `list`, `probe`, `load`, `unload`, `status`, `generate`, `dispose`.
Propuesta: `status` distingue `loaded|unloaded|loading|unloading|failed|unknown`; readback reporta fuente y timestamp.
Propuesta: `EngineScheduler` externo serializa transiciones por recurso y aplica política single-active.
Propuesta: el adapter transforma `GenerateOptions`/`StreamChunk`; no posee cola global ni lifecycle.

Decisión implementada: no duplicar protocolos con nuevos métodos sin consumidores. Descubrimiento, resolución, stream y dispose conservan `ModelDriver` de03; el registro local referencia ese bridge y ofrece list/generate. Probe/status usan `state`, con procedencia y timestamp; `unknown` no significa unloaded. El owner Cordis/ModelDriver existente conserva el cierre de recursos; el registro local solo administra sus contribuciones. Los motores sin bridgeModelDriver lo reportan como no publicado, pendiente de12. No se declara conformidad de esos motores por tener lifecycle registrado.

## 6. Flujo y estados

Discovery lista capacidades sin proceso; probe no inicia motor salvo que contrato lo documente y usuario lo ordene.
`load` obtiene lock, valida modelo disponible, ordena transición y espera confirmación nativa.
Generación solo inicia con estado leído como loaded; scheduler admite capacidad/concurrencia explícita.
`unload` detiene instancia, consulta estado y libera lock cuando recurso termina o resultado queda desconocido.
Registro hace readback al iniciar operación; si no hay fuente nativa devuelve unknown, nunca loaded por deseo.

## 7. Seguridad y recursos

Solo paths de modelos ya aprobados; no ejecutar código de repositorios de modelo ni descargar nuevos pesos.
Proceso llama.cpp loopback autenticado, bind local concreto; no exponer puerto nativo remotamente.
Lock GPU serializa acceso local y guarda lane/PID/tiempo; nunca finalizar proceso que no creó el owner.
Límites de contexto, VRAM y tiempo se validan antes de carga con errores accionables.

## 8. Persistencia y compatibilidad

Selección del modelo/chat usa esquema existente; estado residente es runtime y debe reconstruirse por readback.
No persistir estado loaded como verdad tras reinicio; formato de perfil conserva motor y hash existentes.
Compatibilidad de drivers se declara por capabilities/version; desconocidos quedan visibles y no se habilitan implícitamente.

## 9. Fallos, cancelación y recuperación

Fallos load descargan parcial y devuelven status unknown si backend no confirma estado final.
Cancelación de stream termina iterator y no fuerza unload de una instancia compartida sin política.
Timeout de unload no libera lock si PID/socket aún existe; escalar estado residual al manager.
Readback contradictorio bloquea nueva generación hasta reconciliar; no auto-restart infinito.

## 10. Aceptación positiva y negativa

Positiva: `ChatResidency` depende de contrato/registry, no importa `LlamaCppAdapter` ni `LlamaCppPool`.
Positiva: cargas concurrentes se serializan, unload obtiene readback y unknown nunca se reporta como unloaded.
Positiva: llama.cpp pasa 04 y smoke real con GGUF existente bajo lock RTX 2050.
Negativa: rechazar consultas de catálogo que arranquen motor o cambien modelo activo.
Negativa: rechazar éxito basado solo en fake o status config; sin prueba nativa G1 queda abierta.

## 11. Verificación y rollback

Inspeccionar imports, pruebas de estado/transiciones y proceso/puerto nativo propio; ejecutar solo checks enfocados aprobados.
La evidencia histórica de 00 es anterior al nuevo driver; no se declara verificación de esta propuesta.
Rollback: mantener adapter anterior disponible hasta migrar consumidores y revertir solo cambios L2 propios.
