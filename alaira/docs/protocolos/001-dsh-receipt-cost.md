# Protocolo: Recibos y contabilidad de DSH

Esta propuesta valida únicamente el [ADR-001](../decisiones/001-dsh-receipt-cost.md). No reemplaza el catálogo aprobado ni cambia una regla de producción. Los ensayos sintéticos y las corridas de inferencia se reportan por separado.

### Ensayo de aceptación
Comparar una ejecución de DSH con una llamada válida, otra simulada con dos intentos y una con uso faltante o salida truncada. La ejecución simulada jamás cuenta como N3. Con uso completo, reconciliar cada suma y denominador; cuando falta uso o un reintento no tiene contabilidad verificable, el recibo queda incompleto y muestra la evidencia parcial. Repetir en la ruta real solo después de habilitar la clave. Anotar por separado qué espera la API y qué informó el recibo.

### Cobertura parcial en el evaluador SDK
El evaluador conserva los contadores válidos que ya recibió aunque el turno falle o expire. En un recibo incompleto, `total` y `modelCalls` representan solo lo observado, no la factura ni un conteo exhaustivo. Una notificación de reintento invalida la completitud pero no se cuenta como una llamada adicional: puede corresponder a un intento que ya tiene su evento. Un intento sin mensaje no tiene un campo superior `usage` en el contrato del SDK: el informe v3 conserva la última muestra del stream cuando existe, sin inventar sus tokens. Las pruebas con el doble JSON-RPC cubren estos casos, no la conciliación con un proveedor real.

### Evidencia y salida
El informe debe permitir contestar cuántas tareas se planificaron, cuántas se intentaron, cuántas dieron respuesta, cuántas fueron aprobadas y por qué los tokens se consideran completos o incompletos. Si la facturación todavía no está expuesta, escribir «USD facturados no disponibles». Revisar que no haya secretos ni transcripciones privadas en la exportación.

### Conciliación local del informe
El JSON de ejecución desde v2 distingue cada caso aprobado, fallido, pendiente de juez, con error de infraestructura, desconocido o no ejecutado. Cada tarea exporta los tokens y las llamadas observados, junto con la completitud de esa evidencia. El agregado `tokenCostComplete` se refiere solo al modelo evaluado. No certifica costo del juez ni factura; `cost.basis: "estimated"` sigue etiquetado como estimación.

Desde `alaira-core`, ejecuta `node --experimental-transform-types scripts/check-smoke-execution-report.mjs <informe-sanitizado.json>` con Node 24. Comprueba los conteos contra el detalle, incluida la conciliación separada de entrada y salida contra los intentos cuando hay desglose, y emite solo números y un indicador de completitud. Admite el formato v1 únicamente si incluye `modelCalls` y `costComplete` por tarea. El chequeo no consulta al proveedor, no certifica autenticidad ni convierte el informe en un recibo de lanzamiento.

### Rollback
Revertir el adaptador o el reporte si sus sumas no se pueden reconciliar. Conservar recibos anteriores con su versión y no comparar desgloses que el esquema previo no tenía.

### Evidencia por intento (informe v3)
El consumo se muestra por liquidación del SDK. El contador de entrada sin caché, el de salida y las dos categorías de caché se tratan como disjuntas por contrato de DSH. Si un intento no llegó a crear un mensaje, se toma únicamente la última muestra del stream de DSH; las muestras son acumuladas, no sumandos. Los reintentos iniciados y programados se cuentan por separado, sin sumar otra llamada por cada notificación. Un valor nulo significa que el SDK no lo hizo disponible o que no era válido. Un intento fallido, interrumpido o con medición incompleta no certifica el total de un turno. El identificador de generación queda nulo porque no existe en este contrato de SDK: ni el identificador de sesión ni el de reintento puede reemplazarlo.

El informe contiene huellas SHA-256 del punto de entrada de DSH, Node, los patches en orden, el overlay de perfil si lo hubo y los tres componentes del verificador local. Conserva además las huellas de configuración, catálogo, política y contexto. Estas huellas identifican los componentes observados, no certifican una instalación transitiva completa ni sustituyen un commit o una firma. El verificador de informes concilia la evidencia interna; no vuelve a leer ni ejecutar esos componentes externos.

`billing.providerReportedUsd: null` significa «USD facturados no disponibles». `billing.estimated` es un cálculo separado con los contadores que se pudieron desglosar y la tarifa fechada registrada; no intenta reconstruir el tratamiento real de caché, descuentos o reintentos del proveedor. Un cero estimado no es un cero facturado. El chequeo de archivos v1 y v2 sigue disponible, pero no agrega metadatos que no se recopilaron en esas corridas.

### Reproducción v3 del SDK sin modelo real

En Linux con Node 24.22.3, desde la raíz de esta rama y con las dependencias ya instaladas en el checkout de DSH:

```sh
node --experimental-transform-types --no-warnings alaira-core/scripts/probe-dsh-smoke-report.mjs <checkout-dsh>
```

El runner exige fuentes versionadas limpias en DSH `1685b5d97d63ea2df7483a89f1c658867efba1c3`. Usa el SDK real, el adaptador determinista `alaira-tool-probe` del repositorio y un catálogo fijo de una tarea. Crea un HOME y directorio de trabajo desechables; inicia los procesos sin heredar las variables de la terminal, con telemetría y envíos deshabilitados. Ejecuta `eval validate`, `eval run --split dev --smoke --phase execute`, `eval report --split dev --smoke` y la conciliación v3, sin exportar texto, sesiones ni logs. El directorio temporal se elimina.

Resultado observado: **1/1** tarea intentada, terminada, respondida y aprobada; **1 llamada al adaptador**, **2 tokens sintéticos** (1 de entrada sin caché y 1 de salida), `tokenCostComplete: true`, ningún reintento y estado `committed/stop`. Los campos de caché e identificador de generación quedaron nulos. USD estimado: 0; USD facturados: no disponibles. Esto prueba el recorrido del SDK al comprobante, no un modelo real ni su factura: **N3: 0**.

### Ruta real v3

El [recibo de Tinsel vía DSH](../../evidencias/validacion-por-rama-20261205/README.md) concilia 2/2 tareas, 4 llamadas y 6 955 tokens. El costo por tokens es completo para esas tareas; los USD facturados siguen no disponibles. En informes API v3, el verificador también reconstruye monto, base y costo por tarea aprobada desde la tarifa y el detalle de cobros. Si hubo juez, los campos mínimos de contabilidad van en `judgeBilling`; la completitud de tokens del sujeto no certifica sus costos. Cuando no se exporta la duración o tarifa local, el monto en tiempo no puede recalcularse. La emisión de recibos de lanzamiento conserva su propio catálogo, vínculo con el sujeto y criterios.
