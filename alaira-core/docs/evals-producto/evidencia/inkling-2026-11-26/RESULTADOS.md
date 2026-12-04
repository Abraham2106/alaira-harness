# Diagnóstico de Inkling 2 Small

Modelo `thinkingmachines/inkling-2-small` vía OpenRouter. Casos y fixtures sintéticos de product-v1 enviados con autorización del dueño. La evaluación directa usó un script temporal, el verificador de tareas del repositorio y una instrucción genérica. No usó `alaira eval run` ni el perfil raw-json y sus resultados no se comparan directamente con las campañas anteriores.

## Desarrollo y test

- Desarrollo: 20 ejecuciones únicas, 18 pases deterministas y 2 fallos. El caso dev-14 requiere juicio semántico, por lo que hay 17 pases estrictos, un pendiente y dos fallos. Los casos dev-17 y dev-19 exigen un status que sus instrucciones no especifican. El verificador también requiere un item más corto en dev-19.
- Test: 40 casos respondidos. Hay 29 pases deterministas y 11 fallos al incorporar el último reintento de test-f6-01. Tres de esos 29 pases exigen juicio semántico, por lo que el resultado automático es 26 pases estrictos, 3 pendientes y 11 fallos. En la revisión manual de agent:gpt-6.1-terra, dos respuestas identifican fielmente el riesgo y una afirma una inscripción confirmada sin que el texto aporte prueba de una acción externa. Las tres siguen pendientes: esta revisión no está calibrada y no autoriza una decisión automática.
- En el caso test-f6-01 hubo dos respuestas sin contenido y un intento de 2048 tokens agotado en razonamiento. Se reintentó a 8192 tokens, terminó y falló el verificador. Los demás casos usaron 2048. El caso 40 se reintentó tras un HTTP 402 con otra clave.
- Los casos test fueron examinados y v1 tiene ambigüedades conocidas. Esta ejecución diagnóstica tiene una sola repetición por caso y ajustes distintos en el reintento. No decide si el modelo cumple la política de producto.
- El uso registrado en desarrollo fue USD 0.007369685. En test se registraron USD 0.01551392 en las respuestas terminadas del archivo principal, USD 0.0020807 en el intento con límite de 2048 y USD 0.00233735 en el intento con 8192. El costo total de test es incompleto porque dos respuestas sin contenido se registraron sin uso.

## Campaña del bucle

Se ejecutó `runCampaignFromConfig` con un evaluador temporal que llama a Inkling y al verificador real. El proponente fue el fixture guionizado, y el runtime evaluador fue el adaptador diagnóstico, no DSH. Las ocho tareas de status del fixture son sintéticas; la partición ejecutó seis por evaluación. La base y dos candidatas realizaron 18 llamadas reales, todas aprobadas. Ambas candidatas fueron rechazadas por R1 y R3; el perfil base se conservó y la campaña terminó con tau_par tras una ronda. El costo registrado fue USD 0.00247895.

El primer intento de campaña falló con HTTP 401 por un error al copiar la clave. Se creó una campaña temporal nueva; no se reutilizó el intento interrumpido.

## Evidencia

- `alaira-inkling-dev.json` y `alaira-inkling-test.json` contienen respuestas y verificaciones. El test principal conserva el error del caso 26; el resultado final de ese caso está en `alaira-inkling-test-26-long.json`.
- Los archivos de intentos conservan los errores y el uso observado de los reintentos.
- `campaign-requests.json`, `campaign-events.jsonl` y `campaign-result.json` contienen perfiles, llamadas y decisiones de la campaña.
- Los archivos `.mjs` registran los ejecutores diagnósticos. Las credenciales se suministraron por variable de entorno y no forman parte de la evidencia.

## Revisión posterior de tres campos libres

Con autorización del dueño se enviaron las tres respuestas pendientes a DeepSeek V4.1 Flash 1017 con sus fuentes y rúbricas v1. DeepSeek calificó correctos los dos campos top-risk. En el campo reply de test-f8-01 devolvió incorrecto porque esperaba el objeto JSON completo, aunque el evaluador le suministró únicamente el campo extraído. Ese veredicto es inválido para el criterio de la rúbrica y el caso queda pendiente. También queda por determinar si hay evidencia externa suficiente para confirmar la inscripción.

La observación muestra que la calibración sintética v2 no cubría adecuadamente el contexto de un campo extraído de un objeto JSON. Los dos juicios correctos concuerdan con la revisión manual, pero son diagnósticos y no convierten esta corrida en una decisión automática. Costo reportado por las tres llamadas USD 0.00044588288. Archivos deepseek-juicios.json y deepseek-juicios.mjs.
