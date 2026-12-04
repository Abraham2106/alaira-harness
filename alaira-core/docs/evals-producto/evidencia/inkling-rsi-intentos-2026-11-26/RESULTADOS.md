# Intentos de campaña RSI con Inkling

Se usó un perfil sintético que obliga a responder status pending y seis tareas sintéticas por evaluación. Se fijaron rho 10, una candidata y máximo dos rondas antes de la corrida. El evaluador temporal llama a Inkling mediante OpenRouter y al verificador real. El proponente conectado al launcher también usa Inkling. El evaluador no es DSH de producción.

- Intento 1: las seis tareas de base fallaron como estaba previsto. La solicitud al proponente recibió HTTP 402; su costo quedó incompleto y la campaña se detuvo con cost_unavailable. No se generó una propuesta. Los seis costos de base comunicados sumaron USD 0.00086365.
- Intento 2, con otra clave y una raíz nueva: cuatro tareas de base fallaron y la quinta llamada se interrumpió. Una comprobación separada de la clave devolvió HTTP 402. La campaña registró evaluación interrumpida y costo incompleto; no alcanzó al proponente. Las cuatro llamadas con uso reportado sumaron USD 0.000422385.

Los dos intentos se conservan separados. Los archivos events.jsonl contienen eventos sin contenido de tareas; requests.json registra perfiles, usos y veredictos. El primer intento tiene result.json. El segundo terminó con excepción y no tiene resultado normal. Los importes excluyen llamadas sin uso reportado.
