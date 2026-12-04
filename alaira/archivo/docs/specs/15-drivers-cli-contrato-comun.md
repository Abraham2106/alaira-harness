# 15 — Contrato común de CLI

Estado: implementación parcial de framing; depende de contratos G0/G1. No acredita AgentDriver CLI completo ni CLIs live.

## Avance de preparación — 6 de noviembre de 2026

Commit ac48a92292; [evidencia de alcance y límites](../../planificacion/evidencias/WP2.5-framing-compartido-2026-11-06.md).

El framing compartido se implementa en `packages/sdk/protocol`, que ya utilizan el SDK y el wrapper Codex. La opción de constructor `JsonRpcLineLimits` añade máximo explícito de bytes por frame entrante, UTF-8 fatal, estructuras estrictas, EOF parcial y fallo terminal con código/posición sin payload. Dialectos separados `jsonrpc2` y `codex-jsonl`; la omisión de jsonrpc de Codex es documentada, no una inferencia de compatibilidad. El comportamiento permisivo de consumidores actuales permanece por defecto. Las muestras son sintéticas declaradas, no sesiones grabadas de producto.

Esto NO completa WP2.5: faltan el wrapper AgentDriver versionado, negociación de capacidades/versión, normalización de eventos de tarea, límite acumulado de salida y conexión del fallo del parser al dueño de proceso bajo confinamiento observado. Ninguna CLI queda habilitada como segura por tener parser. El siguiente consumidor debe suministrar sus límites y no puede interpretar EOF como éxito. WP2.6 no se acredita con esta entrega.

Fuentes oficiales consultadas el 6 de noviembre de 2026: [Codex App Server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md) y [ACP overview](https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/protocol/v1/draft/overview.mdx). No fijan por sí solas la compatibilidad con una versión instalada.

Consumo posterior en c705f76cc3: el adaptador Codex admite límite explícito y conecta errores al lifecycle existente; cuatro casos seleccionados con procesos simulados pasaron. [Evidencia](../../planificacion/evidencias/WP2.5-codex-consumidor-2026-11-06.md). No habilita nuevas CLIs ni demuestra confinamiento real.

Wrapper posterior en 2e125d4d2f: RoutedAgentDriver delega a startActivation con admisión host obligatoria y conserva propiedad hasta limpieza. Siete casos sintéticos pasaron; [evidencia y límites](../../planificacion/evidencias/WP2.5-wrapper-agente-2026-11-06.md). No registra CLIs automáticamente ni acredita versiones/confinamiento.

## 1. Objetivo
Definir un `AgentDriver` común para CLIs externas, con versión fijada, parsing único, eventos de streaming, permisos, cancelación, fixtures reproducibles y registro honesto de capacidades.
La integración mantiene la propiedad de proceso y sesión en el Host y reporta claramente los límites del proveedor externo.
Un `AgentDriver` ejecuta trabajo agente; no pretende exponer una API uniforme de generación token a token.
La salida puede contener cambios de archivos y resultado textual, sujetos a los permisos efectivos.

## 2. Estado actual (archivos/símbolos verificados)
- `packages/subagent/subagent-codex/src/` integra Codex por `app-server --stdio`.
- `packages/subagent/subagent-claude-code/src/` integra el Agent SDK y subprocess.
- `packages/subagent/subagent-acp/src/` es adaptador ACP genérico con capacidades restringidas.
- Estos proveedores implementan `SubagentProvider`; no son `LlmAdapter`/ModelDriver.
- Fixtures de protocolos y doubles existen en `packages/subagent/*/tests`; no prueban automáticamente versiones comerciales actuales.
- `subagent-acp/src/index.ts` rechaza capacidades de inicio que ACP no pueda cumplir y propaga terminación por el servicio subprocess.
- `subagent` inyecta contexto capturado del directorio de trabajo en el request; el backend aún puede declarar que no hereda contexto conversacional.
- El proveedor de una pasada no ofrece automáticamente una operación de seguimiento o reanudación.

## 3. Alcance/exclusiones
Normalizar invocación, eventos, permiso/cancel y errores de agente; no unificar protocolo nativo ni usar CLI como proveedor de completions. Sin cuentas nuevas, credenciales, instalación ni envío de prompts a servicios remotos durante preparación.
No agregar funciones de interacción humana que la interfaz común no pueda representar.
La interfaz común no da por garantizada edición de archivos ni acceso a herramientas.
No aceptar hooks de producto como parte del contrato mínimo.

## 4. Dependencias
G0 debe entregar `AgentDriver` y tipos de tool/evento; G1 define policy y auditoría. Antes de adaptadores, acordar 03/05 sobre identidad, contexto y permisos. Documentación no equivale a validación live.
Las interfaces finales serán las aceptadas por el manager, no las propuestas en esta spec.
El formato exacto de eventos debe ser acordado con el dueño de 03 para evitar segundo protocolo.
El parser entrega errores con discriminador estable para UI y auditoría.

## 5. Modelo/interfaces propuestas vs existentes
Existente: `SubagentProvider.start(ResolvedSubagentStartRequest)` y `SubagentCapabilities`; ACP indica capacidades false y `inheritsParentContext=false`. Propuesta: wrapper versionado de esas capacidades con `probe/describe`, parser de eventos común y error estructurado; parser puro separado del transporte, fixtures con origen, versión exacta, fecha y redacción.
Los tipos de evento comunes retienen `provider`, `runId` y secuencia cuando el origen los provea.
Cada fixture documenta protocolo/versión y los campos omitidos o redactados.
Los fixtures usan respuestas sintéticas o sanitizadas, nunca sesiones privadas capturadas por defecto.
Un fixture puede tener solo el fragmento mínimo necesario para el caso.

## 6. Flujo/estados
Resolver ejecutable y versión permitidos; validar capacidades y permisos antes de spawn; convertir stdout/event stream vía un parser compartido; producir started/progress/tool/result/error; finalizar liberando proceso. Rechazar capacidades requeridas que el backend no declara. Reanudación solo si backend confirma identificador durable; de otro modo `unsupported`.
Parser incremental limita el tamaño de frame y acepta fragmentación de bytes entre chunks.
El orden de eventos debe ser monotónico o el parser debe declarar explícitamente que no puede inferirlo.
Separar heartbeats del progreso visible de la tarea.

## 7. Seguridad/recursos
El subprocess existente administra rango/terminación; no es por sí mismo un sandbox de lectura/red ni garantiza policy G1. Requerir permiso outer-host y confinamiento OS probado por versión/operación. Permiso nativo CLI no puede ampliar derechos ni bypassear G1; sin enforcement exterior, live=`unsupported`.
Cwd validado y entorno explícito/redactado siguen siendo necesarios, no suficientes. Límites de salida/tiempo y términos del proveedor se revisan antes de live. Argumentos/env no se imprimen salvo whitelist redactada.
Directorio debe estar en roots autorizados. No usar shells de login que introduzcan perfiles no declarados.

## 8. Persistencia/compatibilidad
Persistir versión/parser y metadata de fixture; no credenciales ni transcript privado innecesario. Eventos se traducen al registro común sin alterar eventos upstream publicados. Cambios de protocolo hacen fallar parser con versión identificada.
El contrato permite proveedor que no reporte progreso, output schema o estado reanudable.
Los IDs de evento de transporte no deben confundirse con IDs persistentes de sesión.
El `AgentDriver` declara si puede enumerar o consultar ejecuciones actuales.

## 9. Fallos/cancelación/recuperación
Separar spawn, protocolo, permiso, salida y timeout. Cancel propaga AbortSignal y termina jerarquía según grace del subprocess; resultado incompleto se conserva como error. No reintentar una tarea posiblemente ejecutada.
Un EOF sin evento terminal no se interpreta como éxito, salvo regla documentada del protocolo/version.
Errores del protocolo y errores de tarea se exponen por separado al usuario.
La terminación limpia del proceso es condición distinta de éxito del objetivo.

## 10. Aceptación positiva/negativa
Positiva: fixtures versionados parsean estructuras; parser rechaza frames malformados; capacidades faltantes producen `unsupported`; cada versión live pasa pruebas de no-bypass de G1 y confinamiento OS por operación/capacidad.
Negativa: CLI con permiso nativo amplio no puede leer/escribir/red/procesar fuera de grants; cambiar flags/modo no evade policy host. Si falta provider OS o evidencia por versión, live=`unsupported`; no se filtra env ni se acepta stdout arbitrario.
Parser emite errores estructurados; duplicados/terminal repetido no completan dos veces; protocolo desconocido falla con versión/offset cuando exista.

## 11. Verificación/rollback
Fixtures prueban parser, no evidencia nativa. Para cada versión CLI, live validation separada prueba que G1 se aplica fuera del CLI y sandbox OS bloquea negativos requeridos; solo instalación/cuenta existentes, sin nuevos secretos.
`sandbox-windows-acl` no demuestra read/network/process isolation; no usarlo como única evidencia CLI. Si no hay provider cualificado, marcar unsupported. Rollback por adapter, contrato común intacto.
