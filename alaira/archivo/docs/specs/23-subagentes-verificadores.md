# 23 — Subagentes verificadores dentro de la tarea

Estado: borrador; la delegación existe, pero no hay verifier dedicado ni autoridad de promoción.

## 1. Objetivo
- Permitir verificadores auxiliares que aporten una opinión/revisión de evidencia dentro de una tarea.
- Separar verificación de proponente, evaluator fijo y manager con autoridad de promoción.
- Limitar cada subagente a pregunta, datos y tools asignados por tarea.

## 2. Estado actual con fuentes y símbolos
- Seam de subagentes: `packages/subagent/subagent/src/` y providers `packages/subagent/subagent-claude-code/` y `packages/subagent/subagent-codex/`.
- `packages/experimental/auto-review/src/index.ts` revisa una llamada a tool antes de ejecutarla; no verifica resultado final de tarea.
- Diagnóstico 00 clasifica verificadores dedicados como PARCIAL; no existen marks ni decisión durable de verifier.
- `AgentRegistry` (`packages/core/agent/src/index.ts`), tools y eventos son mecanismos disponibles; ninguna evidencia actual acredita autorización de promoción.

## 3. Alcance y exclusiones
- Definir verifier por tarea con input filtrado, instrucciones, deadline, tools permitidas y respuesta estructurada.
- Produce opinión estructurada de tarea bajo 22; no emite marks ni un veredicto con autoridad de promoción.
- Excluir acceso a evaluator privado, split sealed, política, ledger mutable, archivos protegidos y promoción.
- El verifier no implementa un agente manager ni puede pedir tools adicionales en ejecución.

## 4. Dependencias
- Requiere 15 (contrato driver agente), 21 (guards) y 22 (task-suite/verifier determinista).
- 24 define autoridad de marks; 25 reserva evaluación y sealed; 28 integra ciclo.
- 17 aplica rutas y límites. Las dependencias 15 y 22 no están cerradas.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: providers de subagentes y mecanismo de delegación; `auto-review` es capability diferente.
- Propuesto: `VerifierRequest` con `taskId`, `checkId`, evidencia mínima, timeout, permisos y `VerifierResponse` con resultado/citas.
- Los verificadores autoritativos son host/deterministas y están registrados/versionados en suite 22; un subagente 23 nunca es ese verifier.
- API devuelve opinión sin credencial de promoción; el mark solo lo emite el verifier host determinista registrado por 22 tras comprobar resultados, no este subagente.

## 6. Flujo y estados
- Task-suite enumera checks; scheduler asigna cada check y proyecta solo evidencia requerida.
- Verifier ejecuta con identidad separada y aislamiento; response se valida contra schema y se enlaza a hashes fuente.
- Estados de opinión: `queued`, `running`, `supports|disputes|inconclusive`, `cancelled`; estas etiquetas no cuentan como pass ni como mark.
- El agregador host determinista de 22 aplica checks obligatorios; los subagentes auxiliares no alteran ese resultado.

## 7. Seguridad y recursos
- Aislar filesystem, red, tiempo, tokens y concurrencia; no compartir credenciales del proponente.
- Filtrar sealed antes de formar request y verificar que no existe acceso indirecto por tools o logs.
- Tratar la respuesta textual como no confiable; solo parser y política fija consumen campos tipados.
- Límite de delegaciones y subagentes por tarea evita fanout y ciclos.

## 8. Persistencia y compatibilidad
- Guardar versión del verifier, config, schema y digest de evidencia revisada.
- Respuesta y referencias se anexan a ledger 24; conservar salida necesaria con retención de datos definida.
- Cambio de prompt/modelo del verifier produce identidad/revisión nueva y no reinterpreta veredictos previos.
- No guardar contenido sealed en un registro visible para proponente o panel.

## 9. Fallos, cancelación y recuperación
- Timeout, schema inválido o provider error resulta `inconclusive`/failed y bloquea decisión positiva.
- Cancelación propaga AbortSignal, finaliza hijo y registra terminalidad; no convertir interrupción en pass.
- Crash recupera como check incompleto y lo reejecuta solo bajo política determinista de 22.
- Resultado divergente entre verificadores queda pendiente de decisión fija; manager no altera evidencia original.

## 10. Aceptación positiva y negativa
- Positiva: subagente auxiliar con versión fijada produce opinión validada y enlazada a hashes; el runner host 22 decide checks por separado.
- Negativa: salida “aprobado” en texto libre, opinión del subagente o respuesta de provider no emite mark.
- Negativa: no hay API para promover, cambiar split/policy o leer sealed desde el contexto del subagente.
- Negativa: timeout, caída, evidencia faltante o estado inconcluso no satisfacen check obligatorio.

## 11. Verificación y rollback
- Probar proveedor real permitido y fake determinista, incluyendo timeout, cancelación, salida malformada y acceso denegado.
- Auditar el contexto completo recibido para confirmar ausencia de sealed, credenciales y authority handles.
- Revertir versión de verifier solo en nuevas tareas; conservar resultados y versión original en ledger.
- No acreditar subagentes verificadores por existencia del seam upstream.
