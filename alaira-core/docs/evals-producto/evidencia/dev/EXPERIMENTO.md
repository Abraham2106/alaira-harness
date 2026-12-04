# Experimento de prompt en dev

Se completaron 40 ejecuciones por revisión, dos por cada uno de los 20 casos de desarrollo. Ambas usaron Qwen2.5 0.5B Instruct Q4_K_M, el mismo binario llama.cpp b12683 y la misma configuración de inferencia. La revisión añadió una instrucción para devolver JSON sin cercas Markdown ni texto alrededor. La hipótesis salió de cuatro artefactos de `dev` con cercas Markdown.

| Revisión | Aciertos | Precisión e IC 95 % | Respuestas inválidas | Fallos de verificación | Segundos por tarea completada |
|---|---:|---|---:|---:|---:|
| Base | 2/40 | 5,00 % (0,89–23,61 %) | 32 | 6 | 51,9785 |
| JSON sin cercas | 2/40 | 5,00 % (0,89–23,61 %) | 26 | 12 | 28,4385 |

Ningún caso cambió de tasa de acierto. Seis ejecuciones pasaron de inválidas a fallar la verificación, sin un aumento neto de precisión. El primer caso de la corrida base incluyó preparación fría del motor, de modo que esta diferencia de duración no permite estimar el efecto del prompt sobre el costo.

Se fijó la revisión JSON sin cercas para la comparación posterior por la disminución de respuestas inválidas, con el mismo número de aciertos. La decisión está pendiente de revisión del dueño. Los hashes y los resultados por repetición están en los informes adyacentes. No se usaron respuestas de test para ajustar el perfil.

Reproducción: `alaira eval run <config-base> --split dev --phase execute`, `alaira eval run <config-revision> --split dev --phase execute`, `alaira eval report <config> --split dev` y `alaira eval diagnose <config-revision> --previous-run dev-qwen05-base`. Las configuraciones solo difieren en `runId` y `profileDirectory`.
