# Checkpoint — admisión de host y herramientas auditadas

WP1.3/1.4 parciales; G1 abierta. Integrado enb61ffe70dd con hooks normales aprobados y árbol limpio. Implementación directa, sin subagentes, preservando lanesL4/L5. El componente nuevo es opt-in y **todavía no se monta en el perfil web del usuario**.

## Implementado

`api-session/admit-prompt` conecta SessionController al control de admisión antes de que el prompt entre en Inbox. Recibe el SessionId ya dirigido y la invocation del Gateway creada en proceso; no recibe un origin suministrado por el cliente. Rechazar el hook impide el encolado. Sin listener, conserva la ruta existente. No agrega eventos persistidos al formato de sesiones.

`packages/alaira/tool-policy` conecta esa admisión al ledger de auditoría y al pipeline real de herramientas. Registra autoridad local solo para principal owner autenticado; origen ausente no se convierte en local. Non-owner y evaluación no se admiten todavía. Las bindings se recuperan de hechos de admisión conservados y los conflictos fallan. Un owner es una autoridad autenticada, no prueba de dirección de red local.

Cada herramienta necesita una clasificación explícita; propiedades heredadas del objeto no son clases. La política conserva decisiones upstream, espera la aprobación real cuando hay ask y registra decisión/aprobación/outcome correlacionados. El guard monotónico revalida binding y digest interno de los argumentos antes del body. El digest no se escribe al ledger. Fallo de auditoría bloquea autorización y cuarentena llamadas posteriores. Un fallo al registrar el outcome después del efecto deja una decisión incompleta; no deshace un efecto ya realizado ni reporta éxito inventado.

```mermaid
flowchart LR
  API[SessionController / invocation host] --> Admit[Admisión antes de Inbox]
  Admit --> Audit[Audit SQLite]
  Tools[ToolRuntime real] --> Pre[Clasificación + decisión]
  Pre --> Ask[Aprobación existente]
  Ask --> Guard[Guard monotónico]
  Guard --> Body[Body de herramienta]
  Body --> Outcome[Outcome durable antes de retorno]
  Pre --> Audit
  Ask --> Audit
  Outcome --> Audit
```

## Evidencia ejecutada

- Diezcasos del pipeline real con agentes y SQLite temporales: sin binding, allow auditado, invocation ausente, short-circuit malicioso a allow, auditoría fallida, espera de aprobación, recuperación de bindings, clasificación heredada, principal no-owner con claimlocal y fallo de outcome después del efecto.
- Una composición YAML/Loader real: carga, denegación de tool no admitida y retirada del guard al disponer exactamente su fiber. No se cerraron los servicios base para simular su retirada.
- Ocho regresiones de SessionController con caso nuevo: identidad de host llega al hook y el rechazo ocurre antes del Inbox; los sources owner/non-owner existentes conservan comportamiento sin listener.
- Tipos, lint y bundle locales pasados. Lint conserva una advertencia previa de directiva unused en SessionController; no se afirma cero advertencias globales. Artefacto construido: activación/disposición del servicio en Node pasó.
- Catálogo Cordis127artefactos/5escritos. Cinco pares bilingües consistentes,53grupos de subsistema conformes. Dependencias solo workspace/offline, sin descargas externas ni requests facturables.

Logs privados `.runtime/wbs-w1-policy-*.log`, excluidos del repositorio publicable. No se ejecutó GPU ni se repitieron builds globales de puerta por este cambio de autorización. Los eventos de admisión son internos y no agregan campos a los RPC ni cambian el formatoSession.

## Pendiente obligatorio

No cerrar WP1.3/1.4 ni G1: falta admisión RC/Tailscale de verdad, identidad remota vinculada al transporte, matriz remota/evaluación, controles técnicos de sandbox, inventario completo de clases y activación probada del perfil web. No asumir que ACLWindows restrinja lectura/red. Subagentes necesitan admisión explícita; no heredan local por defecto. Algunas denegaciones anteriores al hook o por short-circuit se bloquean por el guard sin una nueva entrada auditada; falta cerrar cobertura total.

No se añade una garantía contra plugins host maliciosos o administrador local. El ledger y sus bindings comparten la frontera host-controlada documentada; no resisten sustitución completaDB sin ancla externa. La recuperación no restaura permits de herramientas ni una aprobación pendiente.

Próximo paso: cerrar esas integraciones usando los seams existentes y revisar laneL5 sin fusionarlo a ciegas. Conservar acceso local ya autorizado, datos personales, telemetría apagada y RTX2050. Rollback limitado al commit de este hook/plugin/documentación; no eliminar DB retenidas, sesiones, homes, pesos o lanes ajenos.
