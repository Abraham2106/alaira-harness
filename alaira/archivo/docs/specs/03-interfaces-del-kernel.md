# 03 — Interfaces del kernel

Estado: implementado en el árbol principal, pendiente de cierre de compilación/commit deG0. El usuario asignó ejecución directa al agente principal; el borrador L0 se conserva sin modificar.

## 1. Objetivo

Definir seams pequeños, tipados y verificables para generación de modelos y turnos delegados de agentes.
Separar driver de modelo con streaming de `AgentDriver`, que ejecuta una tarea delegada y entrega eventos.
Permitir cancelación, timeout, herramientas autorizadas y cierre sin cambiar `packages/core/**` en WP-0.3.

## 2. Estado actual con archivos/símbolos verificados

Implementación actual: `packages/alaira/kernel-contracts/src/{types,index,error,conformance}.ts`. ModelDriver reutiliza los tres métodos de LlmAdapter, AgentDriver reutiliza la solicitud/resultado/handle de SubagentProvider y añade fallo tipado opcional. DriverRegistry es un servicio Cordis con registro/disposición y reserva ante cleanup fallido; no carga motores. ToolSchema y SessionEvent se reutilizan por alias. El protocolo de auditoría es host-owned; su helper verifica append/readback y preservación del prefijo, no implementa almacenamiento durable. La suite sintética de04 pasó15casos, incluida composición YAML/Loader. Los puntos siguientes describen la inspección histórica del borrador L0, no sustituyen esa implementación actual.

- Lane L0: `packages/alaira/kernel-contracts/src/model-driver.ts` declara `ModelDriver`, descriptor, request y chunk.
- Su forma actual: `id`, `listModels()` y `stream({model,prompt})`; la firma usa objeto request.
- Inspección actual 2026-11-03 de base: HEAD `2b6f6945ab`, WP-0.1 sigue parcial con tracked/untracked pendientes.
- `agent-driver.ts` declara `AgentDriver.id/run(task)` y resultado con `success|error|cancelled` y eventos.
- `conformance.ts` aporta comprobaciones estructurales y ejercicios de contrato; suite tiene cuatro casos.
- Inspección actual 2026-11-03: L0 sigue en `C:/ah/wt/L0-contracts`, fuera del árbol principal; este borrador no altera ni presupone su integración.
- `packages/llm/llm/src/types.ts`: `GenerateOptions.signal?: AbortSignal`, `StreamChunk` discriminado y `ToolSchema` ya existen en upstream.
- `packages/llm/llm/src/index.ts`: `LlmAdapter.stream(GenerateOptions)`, `listModels(provider)`, `resolveModel(provider,model,signal?)`; `LlmRuntime` expone `stream`, `listModels`, `resolveModelInfo`; no se encontró método público `generate`.
- `packages/llm/llm/package.json` no depende de kernel-contracts; manifiesto L0 sólo lista Cordis como peer actual.
- `scripts/package-graph.ts` recoge aristas de `peerDependencies`; revisión estática muestra una futura arista type-only kernel-contracts → llm sin arista inversa actual, por lo que no se ve ciclo.
- `core/session/src/known-event-types.ts` lista tipos persistidos conocidos; no es API de auditoría Alaira; `core/tools` ejecuta tools por registro/pipeline.

## 3. Alcance y exclusiones

Incluye propuesta de ampliar paquete propio `kernel-contracts` y correspondencia con seams existentes.
Excluye cualquier modificación al core upstream, acceso implícito a `ctx.tools` y ejecución de herramientas por modelo.
No afirma que contratos propuestos existan en el commit integrado ni que drivers nativos los cumplan.
Las cuatro pruebas estructurales/happy-path existentes no cubren errores, cancelación, timeout o cleanup.

## 4. Dependencias

Depende de 01 (base revisable) y aceptación explícita del dueño de WP-0.3/L0.
04 debe implementar guiones y ejercer el contrato; 05, 06 y 10 dependen de 03 y 04.
Los paquetes upstream son pre-stable: si se usa una superficie pública, revisar consumidores según AGENTS del repo.
Antes de fijar firmas de herramientas o auditoría, coordinar con policy (07) y ledger (08).

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: `GenerateOptions` lleva provider/model/messages/tools y una `signal`; `StreamChunk` ya representa texto, razonamiento, tool calls, usage y finish.
Existente: `ToolSchema` declara herramientas del modelo; `LlmAdapter` tiene `stream`, `listModels`, `resolveModel` y preparación de llamada.
Propuesta: ModelDriver conserva `stream(GenerateOptions): AsyncIterable<StreamChunk>` y alinea `listModels`/`resolveModel` con `LlmModelInfo`/`LlmResolvedModelInfo` de `LlmAdapter`; no crear `generate` ni copias de request/chunk/schema.
Propuesta: usar `options.signal` como única señal de llamada; deadline se materializa como señal compuesta caller+timer antes de invocar, sin segundo argumento ni regla de precedencia.
Propuesta: AgentDriver recibe tarea existente y un solo `AbortSignal` de operación; añadir solo el tipo mínimo de tools/context que el adapter no pueda proyectar desde contratos existentes.
Decisión implementada: `DriverError` reutiliza LlmError con códigos `UNAVAILABLE|INVALID_REQUEST|PROVIDER_ERROR|ABORTED|TIMEOUT`; el último se reconoce por el deadline existente de dsh-timeout, sin otro timer ni segundo canal público de cancelación.
Propuesta: capacidades/versiones y owner se declaran en registry Cordis; `ctx.effect` asocia disposer al ciclo del plugin cuando aplique.
Propuesta: el host aplica policy, aprobación, ejecución y auditoría de tool; driver solo emite tool calls model-visible.
No cambiar scripts/package-graph: el grafo actual recoge peers; `dsh-llm` no depende de Alaira.
No convertir `SessionEventMap` o auditoría en un registro dinámico ni modificar su persistencia desde este paquete.

## 6. Flujo y estados

Registry Cordis registra cada driver por id único y devuelve disposer; `ctx.effect` recoge el disposer en el dueño del lifecycle.
Resolución valida capacidades/versión y obtiene instancia; no carga motor ni conecta red durante el descubrimiento.
Llamada valida `GenerateOptions`; un único `options.signal` incorpora deadline compuesto si se fijó timeout.
Stream produce `StreamChunk` hasta fin/error/cancelación; consumidor debe cerrar iterator al cancelar.
Estado del registro implementado: registrado → disposing → eliminado; si cleanup falla, queda reservado y no resoluble. Readiness/busy nativo sigue perteneciendo al motor y no se infiere de la presencia en este registro.
`dispose` es terminal, idempotente y libera solo recursos de instancia; registro libera referencias y listeners.

## 7. Seguridad y recursos

El driver no obtiene acceso global a filesystem, red, shell o herramientas; recibe solo capacidades explícitas.
Tools son referencias declarativas y se filtran por política del origen; driver remoto/evaluador no hereda full access.
Timeout y abort cooperan: abort detiene trabajo cuando el backend lo soporta y siempre cesa la entrega al caller.
Errores excluyen secretos, prompts, cabeceras de autenticación y datos internos no necesarios.
Limitar concurrencia y memoria en owners de recursos; ningún contrato implica GPU libre o exclusividad implícita.

## 8. Persistencia y compatibilidad

Contratos son API runtime efímera; no serializar instancias, señales ni errores con causas arbitrarias.
Solo resultados/eventos validados pueden cruzar al ledger existente; formato y versionado se definen en 08.
Capacidades nuevas deben ser opcionales o versionadas; desconocidas se rechazan con error tipado visible.
No cambiar generaciones publicadas de sesiones ni declarar downgrade/fallback automático.

## 9. Fallos, cancelación y recuperación

`timeout` distinto de `cancelled`; conservar causa interna solo en canal de diagnóstico redactado.
Error durante stream cierra iterator/recursos temporales y nunca retorna éxito parcial como resultado completo.
Si backend ignora abort, caller recibe cancelación/deadline y el adapter sigue responsable de cerrar recurso.
`dispose` repetido no falla; error de cleanup se adjunta sin ocultar el resultado original.
Registro inconsistente o capacidad ausente falla antes de llamar al driver; no fallback silencioso a otro proveedor.

## 10. Aceptación positiva y negativa

Positiva `C03-1`: ModelDriver/AgentDriver distintos; LLM consume GenerateOptions/StreamChunk/ToolSchema existentes; errores/capacidades explícitos.
Positiva `C03-2`: una sola señal por llamada; timeout y abort caller se componen antes de dispatch; prueba combina ambos y verifica cleanup.
Positiva `C03-3`: manifest revisado sin ciclo en dependencias actuales; registry disposal y ctx.effect limpian owner registrado.
Positiva `C03-4`: suite tiene casos error/cancel/timeout/dispose/registro duplicado, además de checks estructurales.
Negativa: cuatro tests actuales no acreditan C03-1..4; fake no basta para cerrar G0 si WP-0.1/0.2 o contrato 03 siguen abiertos.
Negativa: driver no ejecuta tools por cuenta propia, no filtra secretos y cierra iterator/recursos en fallo/cancel.
Negativa: no afirmar lifecycle, versión, auditoría o identidad nativa implementada mientras solo sea propuesta.

## 11. Verificación y rollback

Revisión estática de `GenerateOptions.signal`, `LlmAdapter.stream/listModels/resolveModel`, manifests y `scripts/package-graph.ts`; no ejecutar gates aquí.
Owner L0 valida `C03-1..4` en su lane; no tocar core ni probar cambios no integrados.
Pruebas futuras ejercen casos positivos/negativos con fake 04 y luego con adapters reales en 05/06.
La auditoría LUNA-P0 observó cuatro pruebas en lane y dejó G0 pendiente; no se ejecutaron aquí.
Rollback: revertir solo cambios propios del paquete y conservar consumidores/datos; coordinar versiones antes de retirar API.
