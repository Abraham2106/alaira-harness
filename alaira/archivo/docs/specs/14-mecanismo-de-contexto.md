# 14 — Mecanismo de contexto

Estado: implementación parcial; depende de G0. Commit a4a58d7580 entrega admisión acotada opt-in; WP2.4 y G2 siguen abiertos.

## Inspección de implementación — 5 de noviembre de 2026

La inspección inicial identificó los propietarios de los controles. Después se implementó packages/alaira/context-policy: overlays exactos con versión/hash, límites inmutables de deployment, inspect solicitado/aplicado y ventana unknown, cap de salida registrado por agent/request y admisión de entrada por llm/stream. Guardado/rechazo atómico y restauración tras reinicio se comprobaron en el perfil web real con modelo sintético. No es evidencia de inferencia nativa. Ver [evidencia](../../planificacion/evidencias/WP2.4-contexto-acotado-2026-11-05.md). Compaction/spill editables, cuotas/redacción e inyección rastreable siguen pendientes; no se rebajan los criterios completos de esta spec.

| Control | Seam vigente | Límite que debe respetar la implementación |
|---|---|---|
| Presupuesto de entrada | `llm/stream`, `tokenMeter.measure`, `llm.resolveModelInfo` | Rechazar antes de dispatch; no reescribir el envelope congelado ni llamar exacto al estimador de cuatro caracteres por token. Un límite desconocido conserva estado `unknown`. |
| Reserva de salida | `agent/request` antes de `llm.prepareCall` | Aplicar antes del header durable; una modificación tardía en middleware rompe la reconstrucción del request. Respetar el límite del modelo y el deployment. |
| Contexto adicional | `SystemPrompt.context` y `AgentHandle.inject(UserMessage)` | Contexto de usuario con procedencia, no reemplazo de instrucciones protegidas. Inyección repetida en cada retry duplicaría contenido durable. |
| Compaction | `BasicCompactionEngine` y `modelPolicies` exactas | La configuración es del propietario del plugin, no una capacidad de mutación de su `readonly config`. El perfil web actual no activa este backend. Rechazar una solicitud que no pueda aplicarse. |
| Spill inline | `spill-policy.maxInlineTokens` | El cap incluye referencias y avisos; ante falta de almacenamiento el plugin conserva el original. No es una cuota dura del request ni del disco. |
| Spill persistido | `LocalSpillStore.saveText`, `cleanupPeriodDays` | Hay archivo privado y limpieza por antigüedad, pero no cuotas acumuladas por sesión ni redacción general de secretos. No presentar estas garantías como existentes. |
| Cambio de configuración | `settings.mutate`/`replace`, revisión esperada y `configEditor.edit` | Solo campos volátiles; un propietario no puede usar esta superficie para mutar opciones de otros plugins fuera de su allowlist. Validar el overlay completo antes de publicar cambios. |

Secuencia de implementación: propietario específico de contexto; esquema cerrado versionado/hash; límites de deployment separados de preferencias; activación atómica y rollback; integración en los seams anteriores; evidencia de composición real y rechazo sin alterar el perfil activo. No introducir un panel de opciones que solo guarde metadatos. Las cuotas/redacción de spill deben existir antes de habilitarlo desde perfiles editables. El camino sin overlay conserva el comportamiento upstream.

## 1. Objetivo
Exponer al userland configuración limitada de contexto mediante seams ya presentes para prompt, inyección, compaction y spill, sin modificar el core ni permitir sustitución de políticas del sistema.
El contexto efectivo debe ser reconstruible y atribuible a perfil, sesión y límites del motor.
Cada componente del ensamblado debe tener propietario y regla de precedencia identificables.
El cambio de contexto es versionado por separado de cambios de herramientas.

## 2. Estado actual (archivos/símbolos verificados)
- `packages/core/system-prompt/src/index.ts`: `SystemPrompt`, `system-prompt/assemble`, secciones, contextos y variables.
- `packages/core/agent/src/runtime-types.ts`: `AgentHandle.inject`; implementación de `inject(input)` en `packages/core/agent-loop/src/agent.ts`.
- Existen paquetes `packages/compaction/*`, `packages/context/*` y `packages/spill/*`; `ctx.compaction` y `ctx.spillStore` son servicios documentados.
- `00-estado-actual.md` clasifica el mecanismo como EXISTE; los knobs de userland son alcance futuro.
- `packages/core/agent-loop/src/agent.ts` implementa `inject(input)` y `packages/spill/spill/README.md` documenta almacenamiento por referencia.
- Compaction es un servicio abstracto; capacidades concretas dependen del plugin registrado.
- La política `spill-policy` es opt-in y respeta los límites inline del proveedor.

## 3. Alcance/exclusiones
Declarar parámetros permitidos (presupuesto de prompt, umbral/resumen, política de spill) tras medir interfaces reales. Excluir editar agent-loop, reemplazar secciones completas del sistema, cambiar tools o ampliar almacenamiento fuera de cuotas.
Las opciones que no puedan aplicarse en un backend se rechazan con causa; no quedan como metadatos decorativos.
No abrir una vía para cambiar la secuencia del agent loop o saltar validación de cierre.
Una surface editable debe tener revisión, hash y origen declarado en su propio contrato.

## 4. Dependencias
G0 fija interfaces de evento/contexto. Las specs 17/19 son consumidoras posteriores de este mecanismo y no prerequisitos de ola 2. Límite del modelo debe provenir de definición/driver real, no de input userland sin validar.
Verificar origen y resolución de límites con owner de 05; almacenamiento y retención con provider spill configurado.
La configuración del modelo y el perfil no debe dar por hecho que compaction está habilitada.

## 5. Modelo/interfaces propuestas vs existentes
Existente: puntos de extensión y servicios citados arriba. Propuesta: overlay validado con valores `requested` y `applied`, origen y límites efectivos. El seam conserva propiedad del core; ninguna API nueva se considera existente hasta implementar y revisar en esa interfaz concreta.
La UI debe indicar si el valor es inherente al perfil o un límite aplicado por deployment.
No prometer truncation/compression ratio cuando el proveedor no la reporta.
Separar límites duros del sistema de preferencias blandas del perfil.
La fuente efectiva reporta si un valor fue limitado por deployment o por backend.

## 6. Flujo/estados
Resolver valores del perfil antes de ensamblar; aplicar límites del deployment y del modelo; registrar resultado aplicado. La compaction usa su seam existente; spill produce referencia y preview según política existente. `unknown` cuando provider no informa límite; no aumentar contexto efectivo por declaración.
Los contenidos persistidos se inyectan mediante mensajes rastreables, manteniendo fuente/procedencia cuando el tipo existente lo permita.
La secuencia de armado no debe duplicar contribuciones de plugins en reintentos.
El contenido de contexto se congela antes del envío para que el transcript explique el request.

## 7. Seguridad/recursos
Imponer máximo de tokens y tamaño/retención de spill; redacción de secretos antes de persistir. El userland no cambia permisos, tools, identidad ni instrucciones de seguridad. El contenido inyectado se trata como entrada no confiable.
Una política de spill no puede revelar la ruta privada del archivo al modelo si el seam devuelve referencia opaca.
Establecer máximo de fragmento inline y tamaño total por sesión antes de habilitar un perfil.
La política determina cuánto contenido se conserva y por cuánto tiempo.

## 8. Persistencia/compatibilidad
Guardar knobs como overlay versionado/hash, sin modificar registros históricos de sesión. Los eventos model-visible deben seguir reconstruibles desde el log; cambios al contexto visible agregan evento compatible según reglas de sesión.
No convertir cambios de configuración en mutaciones retroactivas de runs completadas.
Metadatos de overlay no contienen el contenido completo de los prompts versionados.
Revisión de overlay inválido no altera el perfil que ya está activo.

## 9. Fallos/cancelación/recuperación
Valor inválido rechaza overlay completo con error ubicado; sin fallback silencioso a límites mayores. Si compaction/spill falla, seguir el comportamiento documentado del seam y marcar resultado incompleto; no descartar texto original silenciosamente.
Un crash entre guardar spill y emitir referencia debe dejar el dato recuperable o limpiable con seguridad.
Los errores deben identificar qué seam falló sin exponer texto de usuario.
Spill cuyo backend no está registrado falla con estado visible y política definida.

## 10. Aceptación positiva/negativa
Positiva: cada valor efectivo está acotado y muestra fuente; desactivar overlay preserva comportamiento existente; spill/compaction usan proveedores ya registrados. Negativa: usuario no puede modificar instrucciones protegidas, saltar cuotas ni persistir secreto; configuración desconocida no se aplica parcialmente.
El replay de una entrada de modelo debe explicar qué se compactó, qué se derramó y qué se incluyó inline.
Un modelo con límite declarado menor recibe un ensamblado truncado de forma determinista o un rechazo previo.

## 11. Verificación/rollback
Verificar seams por pruebas del paquete propietario, límites bajo/alto, valores inválidos y replay de eventos model-visible. Rollback desactiva overlay sin borrar historial ni spill aún referenciado. No tocar `core/agent-loop` para esta ola.
Las pruebas deben comprobar restauración tras reinicio con las mismas versiones de overlay y spill.
Mantener cambios en los paquetes consumidores; no editar implementation core para lograr el test.
La aceptación requiere que el camino sin overlay continúe pasando el comportamiento vigente.
