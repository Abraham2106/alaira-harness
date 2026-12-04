# Inkling 2 Small en product-v5

Se ejecutaron los 24 casos de test tres veces cada uno con Inkling vía OpenRouter y el perfil raw-json. Se emplearon el runner, el almacén SQLite, la captura de artefactos y los verificadores de Alaira mediante run.mjs. Es una integración diagnóstica; el comando alaira eval run todavía no incluye un host OpenRouter.

Resultado: 72 ejecuciones únicas; 63 pases deterministas y 9 pendientes de juicio semántico. Las nueve pendientes corresponden a los tres casos de resumen. El informe muestra precisión conservadora 0.875 e intervalo Wilson 95 % 0.690–0.957 para 24 casos, considerando pendientes como no aprobados. La política y los casos están en borrador; el catálogo se modificó después de haber observado resultados anteriores. No hay una selección definitiva.

El informe generado calculó USD 0.0120599 con una tarifa estática de referencia. Ese importe no es el costo facturado: los 72 registros de OpenRouter informaron USD 0.020617305 en total, equivalentes a USD 0.0003272588 por cada uno de los 63 pases deterministas. El costo por tarea finalmente completada cambiará si se aprueban o rechazan los nueve juicios y debe incluir sus llamadas. El cálculo monetario del informe debe corregirse antes de usarse para elegir un modelo.

calls.json conserva el uso comunicado por el proveedor, executions.json conserva salidas y veredictos, evals.sqlite contiene las claves de ejecución, report.json y report.md son la salida original del generador, y run.mjs describe el adaptador diagnóstico. La calibración grounded-summary se realiza por separado. Todas las decisiones basadas en este catálogo están pendientes de revisión del dueño.
