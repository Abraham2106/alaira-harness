# Resultados de la evaluación de producto

> **Actualización de auditoría, 2026-11-26.** El conjunto de calibración usado para Nemotron contiene al menos 17 etiquetas claramente erróneas y otros ejemplos ambiguos según una revisión independiente. La matriz y métricas registradas abajo describen la comparación con esas etiquetas, pero no permiten concluir la calidad del juez. Su uso para decisiones sigue inhabilitado. [Revisión de la calibración](../deepseek-calibracion-2026-11-26/RESULTADOS.md).

La comparación inicial consultó una vez la división test de producto, con 40 casos y dos repeticiones por caso. Ambos candidatos usaron el mismo perfil fijado al terminar `dev` y llama.cpp b12683. La decisión es **ninguno alcanza el piso**. Los dos candidatos quedan descartados aun si se contaran como aciertos todos los veredictos libres del juez sin calibrar.

| Candidato local | Aciertos confirmados | Precisión e IC Wilson 95 % | Segundos por tarea completada |
|---|---:|---:|---:|
| Qwen2.5 0.5B Instruct Q4_K_M | 2/80 | 2,50 % (0,44–12,88 %) | 34,516 |
| Qwen2.5 1.5B Instruct Q4_K_M | 0/80 | 0,00 % (0,00–8,76 %) | Indefinido, sin tareas completadas |

El piso global exigía 0,80 en el extremo inferior del intervalo, además de los pisos de familia. El intervalo usa los 40 casos como unidades. Las repeticiones de un caso comparten esa unidad. Los segundos son la unidad de ocupación local, medida desde que comienza cada ejecución hasta que termina su verificación. Las 80 ejecuciones de cada variante entraron al costo. [Informe completo](product-qwen-v1-test.md) · [Datos y hashes](product-qwen-v1-test.json).

En el 1.5B, las 80 respuestas tenían cercas Markdown. El 0.5B tuvo 58 respuestas con cercas y dos veredictos del juez en texto libre. Estas observaciones son agregadas y el perfil quedó congelado antes de la consulta. [Auditoría agregada](auditoria-test.json).

## Calibración del juez

Nemotron 3.5 Bolt E4B Q4_K_M obtuvo 100 % de cobertura, 60,42 % de acuerdo, 79,17 % de falsos correctos y κ de 0,208 en 48 ejemplos sintéticos preetiquetados por un agente distinto. La calibración exigía al menos 85 % de cobertura, 90 % de acuerdo, como máximo 10 % de falsos correctos y κ de al menos 0,70. Sus veredictos se excluyeron de la decisión. Las etiquetas mantienen su procedencia de agente y están pendientes de revisión del dueño. [Registro de calibración](judge-calibration.json).

## Evidencia por criterio

| Criterio | Verificación |
|---|---|
| Suite | La validación de catálogo y `npm run check` ejecutaron las muestras de 60 casos, repartidos en 20 dev y 40 test. Se verificaron respuestas correctas, dos incorrectas por caso y un intento tramposo por caso. Las siete muestras negativas semánticas deben pasar la parte determinista y quedan separadas para el juez. |
| Medición | `alaira eval run` y `alaira eval report` devolvieron 3 con una evaluación válida y ninguna selección. SQLite confirma 160 ejecuciones liquidadas y una consulta de test. |
| Juez | Se usó un modelo distinto y se midió la calibración antes de la corrida de test. Quedó fuera de la decisión por el resultado de calibración. |
| Prompt | En dev real se probó una sola instrucción nueva para entregar JSON sin cercas. Los aciertos quedaron en 2/40, con 32→26 respuestas inválidas. [Experimento y diagnóstico](../dev/EXPERIMENTO.md). |
| Bloqueo | Smoke plantado de 0/10 devolvió 3 en la comprobación previa a fusión. Restituir la respuesta correcta dio 10/10 y código 0. [Registro del bloqueo](pre-merge-acceptance-evidence.json). |
| Continuidad | Interrupción con código 130 tras tres claves liquidadas y una reserva. La reanudación dejó 20 claves únicas, conservó las tres filas originales y registró un intento abandonado. Una caída a 0/10 tras 14 noches de referencia produjo una alerta y la repetición no volvió a emitirla. [Reanudación](interrupted-batch-evidence.json) · [Drift](drift-acceptance-evidence.json). |
| Calidad | La verificación final con `npm run check`, TypeScript y las rutas protegidas se registra en [ESTADO.md](../../ESTADO.md). [Comparación de declaraciones](../tipos.json). |

La comparación y la iteración de prompt fueron inferencias reales de Qwen. La calibración y los veredictos de texto libre fueron inferencias reales de Nemotron. Para demostrar bloqueo, interrupción y caída se usó un DSH guionizado, entradas sintéticas y SQLite real. La comprobación previa a fusión es local.

La medición usa el host de chat gestionado por Alaira y valida los archivos como entregables de texto. Las dos pruebas de conexión de DSH a un modelo real no registraron su proveedor local en el SDK disponible, aunque la prueba de protocolo con doble pasó. La medición es específica de esta ruta y este perfil. [Entorno y comandos](entorno.json) · [Cambios de diseño](../../CAMBIOS-DE-DISENO.md).

Como parte del establecimiento de la línea base se ejecutaron pruebas heredadas que pasaban tareas reservadas a dobles. Ese uso se eliminó al migrar las pruebas a un catálogo auxiliar independiente. La evaluación de producto y los controles posteriores de esta rama usaron sus propios casos.
