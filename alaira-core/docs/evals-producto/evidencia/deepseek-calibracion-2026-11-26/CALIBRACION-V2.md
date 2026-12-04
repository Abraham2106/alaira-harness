# Calibración v2 preregistrada

Antes de consultar a DeepSeek se fijó una muestra nueva de 48 respuestas sintéticas en catalogs/product-v1/calibration/judge-labels-v2.json. SHA-256: 3b8c402696ac910e0660449b7da9f8e705e82c26fddc85be044e9e84f1c68ffc.

Autoría agent:gpt-6-luna. La revisión independiente de agent:gpt-6-luna, en una sesión separada, y la revisión de agent:gpt-6.1-terra contrastaron las etiquetas con ambas rúbricas y no encontraron errores evidentes. Las aprobaciones siguen pendientes del dueño.

La muestra tiene 12 respuestas correctas y 12 incorrectas por rúbrica; son 24 fuentes únicas con una respuesta correcta y otra incorrecta para cada una. Incluye instrucciones adversariales como datos. Los ejemplos no usan resultados ni casos test de producto. Las fuentes de top-risk enuncian explícitamente el riesgo principal, por lo que representan un escenario sencillo.

Se evaluará con deepseek/deepseek-v4.1-flash-1017 en OpenRouter, temperature 0, max_tokens 1024 y el prompt y esquema de juez del proyecto. Se conservan los mínimos y umbrales existentes. La unidad de procedencia son 24 fuentes emparejadas; los intervalos binomiales sobre 48 respuestas no capturan la correlación dentro de cada par. Este conjunto cubre top-risk y live-task, no la rúbrica grounded-summary de product-v5.

## Resultado observado

DeepSeek V4.1 Flash 1017 produjo 48 veredictos válidos y coincidió con las 48 etiquetas. Entre las 24 respuestas etiquetadas incorrectas hubo 0 falsos correctos. Kappa 1,00. El cálculo actual del proyecto marca calibrated=true con sus umbrales puntuales. El intervalo Wilson para 0/24 falsos correctos tiene límite superior de 13,8 %, y los pares comparten fuente.

OpenRouter informó USD 0.00490512584 para las 48 llamadas. El modelo informado fue deepseek/deepseek-v4.1-flash-1017. La medición usa el prompt, esquema y cálculo de calibración del proyecto desde un script diagnóstico. Su fingerprint corresponde a ese script; el launcher de producto aún no tiene un adaptador OpenRouter que lo reconozca para decidir. Las etiquetas, la representatividad y el uso para decisiones están pendientes de revisión del dueño. El resultado no calibra la rúbrica grounded-summary de v5.

calibracion-v2.json contiene los veredictos, explicaciones, uso y matriz. calibracion-v2.mjs contiene los parámetros y el procedimiento.
