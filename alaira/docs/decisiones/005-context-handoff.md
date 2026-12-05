# ADR-005: Compactación y recuperación del contexto

**Estado:** ensayo de regresión documentado; adopción pendiente. Se conserva el [resultado reproducible con replay](../../evidencias/adr005-aceptacion-linux-20261205/README.md) y el [prerregistro](../protocolos/005-prerregistro.md). No modifica el flujo de producción ni reemplaza la comparación con un modelo real. La secuencia de implementación sigue el [plan de Alaira](../PLAN.md).

## Contexto

En una tarea larga, la ejecución puede fallar porque el agente pierde referencias útiles, repite herramientas o afirma terminar antes de verificar. Un reinicio mal hecho elimina el ruido y también la evidencia que hacía posible continuar.

## Decisión propuesta

Comparar por separado historial normal, compactación y reinicio con relevo, comenzando por base contra una sola variante. El relevo propone conservar objetivo, archivos y artefactos referenciados, último estado comprobado, pruebas que se ejecutaron, pasos pendientes y presupuesto restante. Distinguir hechos comprobados de hipótesis del modelo. El reinicio no amplía permisos, no renueva el presupuesto ni sustituye el registro de auditoría.

## Alternativas y consecuencias

Conservar todo favorece trazabilidad, pero hace más costosas las solicitudes y puede agotar una ventana limitada. Resumir libremente es simple, pero puede convertir conjeturas en hechos. Una transferencia estructurada agrega trabajo y una llamada posible; por eso se reserva a casos en los que la medición muestre degradación o saturación.

## Dependencias y verificación

Implementación posterior a las fases 1–2 y con casos de contexto largo en agent-v1. No adoptar un nuevo comportamiento por defecto a partir de una demostración en otro modelo.

La evidencia requerida y las condiciones de reversión están en el [protocolo de verificación](../protocolos/005-context-handoff.md).

## Referencias

[Anthropic sobre tareas largas](https://www.anthropic.com/research/harness-design-long-running-apps) y [estudio con modelo fijo](https://arxiv.org/abs/2608.26218).
