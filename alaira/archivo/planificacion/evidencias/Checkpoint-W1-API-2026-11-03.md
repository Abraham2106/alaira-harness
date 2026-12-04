# Checkpoint — bridges API y tope estimado por solicitud

Ejecución directa del agente principal, sin subagentes. Implementación en `packages/alaira/api-drivers`; no se creó cuenta, clave real, saldo, reserva monetaria ni sistema de presupuestos por período.

## Alcance y decisión

WBS1.2 pide OpenRouter/DeepSeek como ModelDriver y tope de coste. La reserva previa que propuso el agente no era requisito literal del WBS; el usuario pidió aclararlo. Se implementa el alcance mínimo: una política explícita de estimación por solicitud, con tarifa declarada/vigente, outputmax y contexto declarado por el adapter. No se equipara una estimación a factura del proveedor.

ApiDrivers delega en ctx.llm y conserva credenciales y transportes existentes. El guard cubre las llamadas ordinarias de las rutas protegidas y las llamadas por ModelDriver. Falta de política, tarifa vencida, estimación excesiva, límite de salida ausente/excesivo o contexto desconocido bloquean generación. No se reescriben los requests congelados. Registros y status no llaman a proveedores.

El web bundle monta el componente para openrouter/deepseek-official. Los aliases requieren configuración explícita. No se inventan precios ni un valor monetario por defecto. La guía de upgrade documenta el nuevo requisito para usuarios API. Los motores locales no forman parte de las rutas protegidas.

## Evidencia ejecutada

| Comprobación | Resultado y alcance |
| --- | --- |
| YAML/Loader + pi-ai/OpenRouter + DeepSeek API-key reales |10casos pasados; respuestas SSE sintéticas en loopback, nunca un registro cloud inventado |
| Controles negativos | Solicitudes rechazadas antes deHTTP; precios faltantes/vencidos/excesivos y outputmax inválido |
| Lifecycle | Consumidor pausado, cancelación, deadline y remoción del registro por su fiber |
| Defaults del perfil | Fila web sin config materializada por Loader; ceroHTTP |
| Tipos/lint/bundle del paquete | Pasaron; bundle9,43kB |
| Entrada pública construida | Importación, composición y teardown pasados con Node; sin providers/credenciales/red |
| Catálogo Cordis |127artefactos calculados,3escritos |
| Documentación | Cuatro pares consistentes, guía de upgrade conforme y53grupos de subsistema conformes |
| Dependencias | Solo enlaces workspace, offline, cero descargas de paquetes externos |

Una comprobación adicional encontró que el schema transformado validaba también la entrada sin defaults: la fila web vacía no arrancaba. Se corrigió localmente usando la validación del objeto resuelto y default raíz; se añadió la regresión Loader y se comprobó también el artefacto construido. El fallo y la corrección no se convierten en prueba de cuenta cloud.

Logs privados en `.runtime/wbs-w1-api-*.log`; no se incorporan al repositorio publicable. La validación genérica previa de enlaces del corpus tiene deudaD15; no se afirma que todo el corpus esté verde por estas comprobaciones acotadas. No se repitieron GPU ni builds globales de puerta por este módulo API.

## Límites y continuación

No hay acceso cloud validado ni facturas medidas. Las estimaciones usan bytes y un margen declarado; no son tokenización exacta. Se rechaza media sin política de precio soportada. WP1.2 queda implementada localmente con validación live pendiente; G1–G4 permanecen abiertas. Continuar con WP1.3/1.4, leyendo specs07/08 y revisando los lanesL4/L5 preservados antes de integrar.

Rollback: revertir solo commits de este componente/defaults, con su fila web, manifiestos, alias y documentación. Conservar pesos, homes, sesiones, credenciales y lanes ajenos. Telemetría y envíos siguen apagados.
