# 06 — Drivers API: OpenRouter y DeepSeek

## Alcance vigente — 4 de noviembre de 2026

El usuario aceptó manualmente el funcionamiento del modelo local tras conversar y descargar/cargar el modelo. Esta aceptación no añade mediciones nuevas de VRAM ni benchmarks. La validación del proveedor DeepSeek oficial queda excluida por instrucción expresa; se conserva su código y la atribución MIT. RC permanece aplazado y desactivado. Para la entrega de ola 1 sin RC, los únicos pendientes son seguridad de evaluaciones y operación de auditoría; no reabrir los recorridos locales ya aceptados. Esto no cierra las olas 2–4 ni la G1 original.


Estado: implementación local en curso en packages/alaira/api-drivers; aún sin commit y sin validación cloud. G1 no acreditada.

## 1. Objetivo

Exponer OpenRouter y DeepSeek como `ModelDriver` usando adapters/proveedores existentes.
Aplicar límites de coste, contexto y uso antes de solicitudes facturables.
Probar streaming con fixtures sintéticos o capturas cuya fuente/licencia esté declarada.

## 2. Estado actual con archivos/símbolos verificados

Actualización: ApiDrivers publica ModelDriver sobre ctx.llm; conserva transporte y credenciales de cada proveedor. El guard de llm/stream cubre las rutas listadas incluso sin usar el bridge. Nueve pruebas YAML/Loader usan adaptadores reales con SSE sintético local, incluyendo OpenRouter y DeepSeek, rechazo sin HTTP, cleanup pausado y cancelación/deadline. Son pruebas de composición/protocolo; no acceso cloud ni medición de una factura. Los párrafos siguientes conservan la inspección histórica inicial.

Inspección directa 2026-11-03: HEAD `2b6f6945ab`, WP-0.1 parcial con status tracked/untracked pendientes.
`00-estado-actual.md` ubica OpenRouter en `packages/llm/llm-pi-ai` y DeepSeek en `packages/llm/llm-deepseek`; se volvió a comprobar que esas rutas existen.
`deepseek-harness/packages/llm/llm/src/index.ts` expone base `LlmAdapter`; `types.ts` declara `GenerateOptions` y `StreamChunk`.
El diagnóstico cita `provider-data.generated.ts` y fixture de catálogo OpenRouter 2026-09-02; no se ha recertificado frescura/precio del catálogo.
Credenciales y cuentas permanecen externas; esta tarea no leyó valores ni valida acceso live.
L0 `ModelDriver` básico no tiene aún límites de coste o error/cancelación completos acreditados; su lane no está integrada en esta base.

## 3. Alcance y exclusiones

Incluye adapter puente, catálogo, límites explícitos y suite común con driver fake.
Excluye petición en vivo a cuenta, nuevos cargos, guardar secretos en docs/tests y añadir proveedores no acordados.
No declarar fixture “grabado oficial” si fue generado sintéticamente ni inventar procedencia.

## 4. Dependencias

Depende de contratos aceptados 03/04 y G0; G1 requiere también llama.cpp real.
Usa paquetes y owners existentes de `llm-pi-ai` y `llm-deepseek`; coordinar cambios con L3.
Política y auditoría 07/08 deben cubrir origen remoto, coste y metadatos de solicitud.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: adapters `LlmAdapter`, `GenerateOptions`, `StreamChunk`; catálogos y configuración de proveedores.
Propuesta: mapper `ModelDriver` que conserva metadatos de modelo y traduce errores a códigos del contrato.
Decisión tras aclaración de alcance: tope estimado por solicitud, configurable; faltante de límite o tarifa bloquea el request de las rutas protegidas. La propuesta anterior de presupuesto por período/reservas no era requisito del WBS y no se implementa un sistema contable.
Propuesta: catálogo informa identificador exacto, moneda/unidad documentada y fecha de actualización conocida.
No se fija valor económico por defecto ni se afirma que estimación local equivalga a factura final.

## 6. Flujo y estados

ListModels consume catálogo permitido sin exponer secretos y marca edad/origen de datos.
Antes de stream, comprobar proveedor habilitado, presupuesto, contexto y `AbortSignal`.
Traducir chunks con orden y finish reason; al terminar guardar métricas no sensibles conforme a 08.
Errores HTTP, límite y desconexión conservan clase; no reintentar automáticamente un POST potencialmente cobrado.

## 7. Seguridad y recursos

Secretos se obtienen del mecanismo de credenciales existente y nunca se devuelven al driver o logs.
Red remota solo al endpoint configurado y TLS verificado; no aceptar URL controlada por prompt.
Cost caps son fail-closed; cancelar solicitud no implica que proveedor haya dejado de cobrar.
No enviar contenido de sesión a telemetría; evidencia de requests debe redactar cuerpo y headers.

## 8. Persistencia y compatibilidad

Credenciales viven fuera del repo; preferencias de límites pueden persistir en settings versionados.
Fixture registra esquema, fecha, fuente oficial o etiqueta `synthetic`; no guardar conversación privada.
Cambios de modelo/catálogo toleran campos desconocidos sin asumir precio o capacidad.

## 9. Fallos, cancelación y recuperación

Falta de clave reporta unavailable sin imprimir ruta o valor secreto.
Timeout/cancelación detiene consumo local; el resultado no garantiza que el proveedor deje de cobrar. Auditoría de la invocación se integra en08; no se crea una reserva monetaria ni se afirma reversión de cargos.
Presupuesto agotado bloquea antes del envío; error de proveedor no se transforma en respuesta vacía exitosa.
Fixture inválido se rechaza con origen visible; no se sustituye por datos inventados.

## 10. Aceptación positiva y negativa

Positiva: los adapters pasan la suite 04 y mismo request produce chunks equivalentes al contrato.
Positiva: límites detienen antes de request y el error informa proveedor, causa y estimación sin secreto.
Positiva: cada fixture tiene fuente/licencia o etiqueta sintética y no contiene contenido privado.
Negativa: no declarar conformidad por listado de catálogo ni por test contra HTTP mock solo.
Negativa: rechazar requests con límite ausente, clave en evidencia o reintento de cobro oculto.

## 11. Verificación y rollback

Revisar tipos y suite focal; verificación con cuentas queda separada y requiere autorización/costos explícitos.
La spec no ejecutó requests, tests ni comprobó cuentas; integraciones existentes no equivalen a prueba real actual.
Rollback: retirar adaptador bridge y preservar configuración/credenciales existente sin imprimirlas.
