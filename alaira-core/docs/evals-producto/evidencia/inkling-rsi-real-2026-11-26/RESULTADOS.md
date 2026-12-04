# Dos rondas sintéticas con Inkling

Campaña preregistrada por agent:gpt-6.1-terra con un prompt base que obliga a responder status pending. Inkling 2 Small, vía OpenRouter, actuó como proponente y generador de las respuestas evaluadas. El evaluador de la campaña es un adaptador diagnóstico temporal que invoca al modelo y al verificador real; no es DSH. Las seis tareas por evaluación son fixtures sintéticos de status.

En la primera ronda la base falló 6/6 tareas. El proponente recibió cuatro fallos held-in y modificó el prompt para responder con el JSON solicitado. La candidata pasó 6/6, con 954 tokens observados para su evaluación frente a 2091 de la base. R1–R5 aceptaron la candidata y se promovió el perfil 671167a58ea4c94b786970244944b7821ff384bfe090bfe5b6ea105feed7043d.

En la segunda ronda se evaluó ese mismo digest como base y pasó 6/6. El proponente recibió diagnóstico held-in sin fallos y añadió una restricción de formato. La candidata pasó 6/6 y R1 la rechazó por no mejorar la tasa. La campaña conservó el perfil y terminó por tau_par.

La configuración fijó una candidata por ronda, dos rondas como máximo y rho 10; está pendiente de revisión del dueño y no es una política de producto. El fixture contiene cuatro tareas held-in y dos held-out por evaluación. Es una prueba de continuidad y mejora sobre un fallo plantado; no mide generalización ni demuestra que el sistema mejore su capacidad de crear mejoras.

El adaptador diagnóstico registró 24 llamadas de evaluación y USD 0.003421465 comunicados por OpenRouter. Las dos llamadas del proponente registraron 3462 tokens en total; su costo monetario no fue capturado, por lo que el costo total de campaña es incompleto. El adaptador de evaluación guardó veredictos y usos, pero no guardó las respuestas crudas; no pueden revisarse sus contenidos de forma independiente.

result.json, events.jsonl, manifest.json y las bases SQLite registran identidad, decisiones y observaciones. proposals conserva los diagnósticos y propuestas sin claves. requests.json registra los usos y veredictos por tarea. campaign.mjs documenta el evaluador diagnóstico y la configuración.
