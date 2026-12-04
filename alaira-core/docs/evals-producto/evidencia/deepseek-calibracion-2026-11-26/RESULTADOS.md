# Calibración exploratoria de DeepSeek V4.1 Flash 1017

Se ejecutaron 48 ejemplos sintéticos del conjunto product-v1 con DeepSeek en OpenRouter y las dos rúbricas top-risk y live-task. Las 48 respuestas fueron válidas. Frente a las etiquetas originales resultaron 28 coincidencias, 20 de 24 ejemplos etiquetados incorrectos calificados como correctos y kappa 0.167. Costo comunicado por el proveedor USD 0.005002166.

**La referencia es defectuosa.** Una revisión independiente de agent:gpt-6-luna encontró 17 respuestas etiquetadas incorrectas que concuerdan con la fuente y rúbrica: cal-14 a cal-23, cal-39, cal-42 y cal-44 a cal-48. Señaló siete ejemplos adicionales ambiguos: cal-24, cal-26, cal-28, cal-32, cal-35, cal-40 y cal-43. Estos hallazgos están pendientes de revisión del dueño.

Las métricas anteriores comparan contra etiquetas defectuosas y no permiten determinar la calidad de DeepSeek. El mismo problema afecta la calibración anterior de Nemotron realizada con este conjunto. Ninguna de las dos calibraciones habilita una decisión automática. Se prepara un conjunto nuevo separado; sus etiquetas se revisarán antes de ejecutar otro juez.

Archivos: calibracion-v1.json contiene veredictos, explicaciones, métricas y uso. calibracion-v1.mjs registra los parámetros y usa buildJudgeMessages, parseVerdict y calibrateJudge del repositorio. Los ejemplos de entrada y etiquetas originales se encuentran en catalogs/product-v1/calibration/judge-labels.json.
