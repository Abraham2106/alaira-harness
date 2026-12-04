# Cambios de diseño

## PE-0.2 · Aislamiento de la puerta de pruebas

La puerta heredada usaba tres pruebas que cargaban tareas reservadas y las pasaban a evaluadores con dobles. Las corridas de la base y de PE-1.1 alcanzaron esas tareas sin modelos reales. Sustituimos esos datos por fixtures independientes para conservar las mismas verificaciones sin volver a ejecutar tareas del catálogo reservado. La comprobación de solapamiento de la suite de producto seguirá comparando identidades y hashes de entrada sin ejecutar las definiciones reservadas.

## PE-2.2a · Política congelada y aprobaciones del agente

Se separó la fijación de los pisos de la entrega de casos. La política se congela en Git antes de revisar o ejecutar `test`. El objetivo permite aprobaciones por un agente identificado. Las fichas que requerían aprobación humana como precondición se ejecutan con aprobaciones del agente y evidencia marcada como pendiente de revisión del dueño. Se mantiene el requisito de que el revisor de un caso sea distinto del autor.

El contrato del cargador exige que los pisos de un `test` existente sean alcanzables. Un catálogo que contiene únicamente `dev` permite validación y diagnóstico, y su informe de desarrollo queda sin selección. La identidad de la suite incluye los hashes de bytes de tareas, metadatos, rúbricas y muestras para que un recibo también detecte cambios en las pruebas del verificador.

## PE-3.3 · Motor local administrado y alcance de la medición

Se mantiene la ruta DSH SDK. La comprobación de protocolo con la fuente del SDK y un doble local pasó. Dos pruebas con la compilación disponible y un modelo real fallaron al registrar el proveedor local en la inicialización de DSH. Se añadió una ruta local explícita `llama.cpp` que ejecuta inferencia real, usa el mismo perfil en la comparación, y evalúa la respuesta con el hijo verificador. Para tareas de archivos, la respuesta contiene un mapa de entregables y el evaluador valida ese mapa sin ejecutar comandos. Sus resultados no se extrapolan al agente DSH ni a su uso de herramientas.

El modo local administra un solo proceso por etapa bajo el bloqueo compartido y fija los hashes de motor y pesos en la identidad. Al comparar, un juez no calibrado no puede convertir un ejemplo en acierto o rechazo. Se puede descartar una variante si incluso contando como aciertos todos los veredictos del juez no calibrado, los fallos deterministas impiden alcanzar el piso.

## PE-4.4 · Calibración separada de la ejecución

La identidad de la corrida liga el modelo juez desde el principio. El estado de calibración puede actualizarse al incorporar un registro que coincida con ese juez y las rúbricas, sin invalidar las reservas de las respuestas ya medidas. Se admiten etiquetas sintéticas preparadas independientemente por un agente, identificadas como tales y pendientes de revisión humana. Se excluyen ejemplos de test y se conservan los umbrales de calibración originales.

## RSI · verificadores opt-in compatibles

Se amplía el contrato de json-subset con allowExtra opcional, por defecto true, y el de text-checks con ignoreCase opcional, por defecto false. Las opciones permiten expresar claves exactas y comparación sin distinción de mayúsculas sin cambiar la semántica de catálogos previos ni de definiciones existentes en memoria. La detección semántica de afirmaciones falsas requiere un juez calibrado o una verificación adicional y queda pendiente.

## RSI · respuestas de forma exacta y resúmenes

Se fijó allowExtra: false en las 25 tareas JSON de product-v5 cuyas instrucciones enumeran exactamente los campos. Las cinco tareas de resumen pasan a juicio semántico, con ejemplos que superan comprobaciones literales pero son incorrectos. El juez no calibrado deja el resultado pendiente. Se retiraron las búsquedas literales de nombres de servicio en dos resúmenes para permitir mayúsculas sin flexibilizar identificadores u otras palabras que deben ser exactas. La rúbrica debe comprobar que el servicio aparece y que la respuesta refleja los hechos. Los cambios son post hoc sobre un catálogo de test ya observado y no se presentan como holdout nuevo.

## RSI · patch de perfil para DSH desde launcher

El launcher genera el patch Cordis de personaSuffix mediante el adaptador existente para perfiles compuestos solo de prompts txt/md. Rechaza superficies no soportadas en vez de excluirlas sin aviso. Los evaluadores inyectados mediante seams continúan recibiendo el formato alaira-profile-v0 para preservar los contratos de prueba. La ruta queda verificada con runtime guionizado; la integración con un DSH y un modelo reales sigue pendiente.

## RSI · proponente y manifiesto de campaña

El launcher admite kind openrouter además de scripted. Se transmite solo la proyección de diagnóstico held-in y archivos editables, limitada por las funciones existentes. El proveedor recibe esos datos y el modelo devuelve un patch validado antes de crear el worktree. La propuesta se reserva en exclusiva antes de la llamada y se registra con uso de tokens, o el costo queda incompleto. No se registra ninguna credencial.

El manifiesto nuevo liga el digest de fuentes, modelo, evaluador, catálogo, plan, configuración del proponente, loop, actor y objetivo. El digest canónico permanece estable al reanudar y los eventos nuevos usan identificadores únicos. La identidad real del modelo y las dependencias ejecutadas aún requieren verificación independiente del host. Las campañas antiguas sin los campos nuevos conservan su contrato previo.

## Costos reportados y juicio incompleto

agent:gpt-6.1-terra: OpenRouter comunicó un cargo distinto del estimado con la tarifa estática en la corrida v5. El registro puede conservar USD comunicados por proveedor y el resumen identifica si su base es reportada, estimada o mixta. No se comparan bases mixtas o reportadas con estimadas como si fueran equivalentes. Si hay llamadas del juez sin costo monetario incluido, el costo por ejecución aprobada queda incompleto. La unidad del denominador son ejecuciones aprobadas, no casos únicos; las repeticiones cuentan por separado. Los reintentos de juicio no pueden reducir el costo ya registrado. Quedan por instrumentar el costo real del juez y la integración productiva de OpenRouter. Pendiente de revisión del dueño.

El goal M4 exige distinguir una comparación sin evidencia de un rechazo comprobado. Se ajusta 03 §6: `none` solo cuando todas las variantes fueron rechazadas; sin evidencia o con resultados incompletos/provisionales, `incomparable`. Una estimación parcial no se rotula como cota inferior monetaria.

## Contexto de campo para el juez

agent:gpt-6: en un caso v1 el juez rechazó un campo `reply` porque esperaba el objeto JSON exterior que no recibió. El contrato `JudgeRequest` añade el puntero opcional `field`; el prompt v2 aclara el alcance y escapa ese dato. El mismo campo se conserva en ejemplos inline de calibración y en su hash. El registro incluye las combinaciones de rúbrica y campo con algún veredicto decidido; sin cobertura de una combinación usada en la suite, el juez se considera no calibrado. Una sola observación no demuestra calidad por grupo. Las calibraciones previas no cubren esta versión del prompt; ninguna se reutiliza para decidir. Falta una muestra independiente y una corrida real bajo la nueva versión.

## Cliente OpenRouter para evaluación

agent:gpt-6: se añade un cliente compartible por los adaptadores de producto y juez, con endpoint HTTPS fijo, respuestas y solicitudes acotadas, uso solicitado explícitamente y errores sin cuerpo ni clave. `usage.cost` se conserva como USD informados; uso parcial de tokens conserva el mínimo observado sin declararlo completo. HTTP 402 y 429 se distinguen; el consumidor debe aplicar la política de parada y espera. Referencias: [contabilidad de uso de OpenRouter](https://openrouter.ai/support/) y [campos de respuesta](https://learn.openrouter.ai/courses/first-request/read-the-response). El cliente aún no está conectado al CLI ni impone por sí solo el límite de USD 1: hace falta una clave con límite efectivo y un control durable por corrida. No se ejecutaron llamadas reales en este paquete.

El proponente OpenRouter anterior mantiene su cliente propio: la línea RSI está fuera del goal M4. El cliente nuevo se compartirá entre el juez y el evaluador de producto; todavía falta probar ambos consumidores.

## Facturación de los intentos del juez

agent:gpt-6: `JudgeReply` comunica importes USD conocidos y si cubren todos los intentos; el registro conserva la suma y su completitud. En API USD, el resumen incorpora los cargos del juez y solo devuelve costo por ejecución cuando todos los gastos y el uso están completos. La facturación mixta se marca como tal y no se compara con importes exclusivamente informados. SQLite impide disminuir importes o convertir evidencia previa incompleta en completa. Al abortar un intento con costo observado se conserva el importe conocido y se propaga la cancelación. Una interrupción brusca durante una llamada sin reserva durable sigue siendo una brecha abierta; falta conectar y probar el juez OpenRouter real.

Los fallos `judge-failed` se reintentan mediante `resolveJudgement`; `reopen` los rechaza para no borrar su costo. La revisión también halló que reabrir un fallo del evaluador puede borrar cargos ya observados: esa brecha debe resolverse antes de usar el host real o afirmar costo completo.
