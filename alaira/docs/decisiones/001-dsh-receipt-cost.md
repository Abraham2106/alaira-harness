# ADR-001: Recibos y contabilidad de DSH

**Estado:** implementado y validado en la rama de contabilidad con una prueba de transporte real de DSH. El informe v3 no es un recibo de lanzamiento. La secuencia de implementación sigue el [plan de Alaira](../PLAN.md).

## Contexto

Un turno terminado no demuestra que sus llamadas estén contabilizadas. En el [runtime SDK](../../../alaira-core/src/hosts/dsh-sdk/runtime.ts), el contador de entrada combina entrada normal y caché. El informe v3 conserva los componentes cuando el SDK los entrega. El simulador comprueba el transporte, no reproduce la facturación. Mezclar las dos cosas puede convertir un intento no medido en un candidato aparentemente más barato.

## Decisión propuesta

Mantener R3 en tokens completos y el mismo umbral. Registrar por intento, si la ruta lo expone, entrada no cacheada, lecturas y escrituras de caché, salida, estado final, reintentos e identificador de la generación. Distinguir «no disponible» de cero; no sumar buckets solapados. Conservar un mínimo de tokens observados si la ejecución falla, sin certificar que sea el total. La factura del proveedor y la estimación con tarifa fechada son campos distintos; no usar una para rellenar la otra. Incluir identidad del modelo/ruta y huellas del runtime, configuración, overlays y verificador sin guardar credenciales ni sesiones privadas.

## Alternativas y consecuencias

Recalcular todo desde la tarifa de lista es fácil, pero no prueba lo cobrado ni detecta llamadas perdidas. Cambiar R3 a USD ahora confundiría dos unidades, introduciría cambios de tarifa en la comparación y exigiría un nuevo protocolo. El evento por intento añade almacenamiento y trabajo en el adaptador; exportar solo metadatos necesarios.

## Dependencias y verificación

Cerrar fases 1–2 antes de probar optimizaciones reales: producir el primer recibo por DSH con la clave ya configurada en el entorno. Después, comparar recibo y proveedor cuando la ruta entregue identificadores. En caso de fallo, conservar el diagnóstico y no cambiar la regla.

La evidencia requerida y las condiciones de reversión están en el [protocolo de verificación](../protocolos/001-dsh-receipt-cost.md). En la [corrida real](../../evidencias/validacion-por-rama-20261205/README.md), las dos tareas pasaron y se conciliaron cuatro llamadas y 6 955 tokens. DSH no expuso generación ni USD facturados en esas respuestas; no se sustituyen por identificadores de sesión o estimaciones.

## Referencias

[Uso y caché de OpenRouter](https://openrouter.ai/blog/tutorials/prompt-caching-sticky-routing/) y [criterio R3](../../../alaira-core/src/gate/rules.ts).
