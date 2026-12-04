# 09 — Protocolo experimental

Cómo se comprueba si el ciclo mejora al harness base, de forma que el resultado se sostenga ante una revisión crítica. Este documento es la base del **prerregistro** de H4: lo que aquí se fije antes de correr no se cambia después de ver datos.

Los números marcados como *por fijar* se deciden con la baseline de H3 y quedan escritos en el prerregistro.

## 1. Pregunta e hipótesis

**Pregunta.** Con el modelo fijo, ¿el perfil que produce el ciclo resuelve más tareas nuevas que el harness base?

| Hipótesis | Enunciado | Se contrasta con |
|---|---|---|
| H-A (principal) | El perfil final de C1 supera a C0 en la partición sellada | Diferencia pareada por tarea |
| H-B | La compuerta aporta: C1 supera a la ablación sin compuerta en la partición sellada | Diferencia pareada |
| H-C | La mejora medida en held-out sobreestima la real | Inflación = ganancia en held-out − ganancia en sellado |
| H-D | El costo del perfil final no supera el techo acordado | Tokens por tarea frente a C0 |

Solo H-A decide el resultado del experimento. Las demás son secundarias y se reportan como tales.

## 2. Condiciones

| Condición | Qué es | Para qué |
|---|---|---|
| **C0** | Harness base, sin ciclo | Punto de comparación |
| **C1** | Ciclo completo con la compuerta R1–R5 | Lo que se quiere evaluar |
| **C-abl** | El mismo ciclo, mismo proponente y presupuesto, aceptando todo candidato admisible sin compuerta | Separar el efecto de "editar" del efecto de "seleccionar" |
| C-H (opcional, H6) | Ciclo con un proponente de Hermit | Comparar métodos de propuesta; se reporta aparte |

Las condiciones C0–C7 del borrador original siguen disponibles en `protocol/conditions.ts`; este protocolo ejecuta el subconjunto mínimo que responde la pregunta principal.

## 3. Unidades, particiones y repeticiones

- **Unidad de análisis:** la tarea. Las repeticiones y las semillas se promedian dentro de cada tarea antes de comparar.
- **Particiones** (mínimos): 30 held-in, 20 held-out, 30 selladas, estratificadas por familia de tarea. Partición determinada por una semilla registrada.
- **Papel de cada partición:**

| Partición | Quién la ve | Para qué |
|---|---|---|
| Held-in | Proponente (trazas de fallo) y compuerta | Diagnosticar y exigir que no empeore |
| Held-out | Solo la compuerta, como aprobado o rechazado | Exigir que el cambio generalice |
| Sellada | Nadie durante la campaña | Medir el resultado final, una sola vez |

- **Repeticiones del ejecutor:** 3 por tarea en cada evaluación.
- **Semillas del proponente:** 3 por condición con ciclo. Cada semilla es una campaña independiente desde el mismo perfil base.

## 4. Variables controladas

| Variable | Cómo se fija | Cómo se verifica |
|---|---|---|
| Modelo | Un GGUF identificado por SHA-256 | Lectura de identidad antes y después de cada repetición |
| Motor y cuantización | Versión de llama.cpp y parámetros de carga en el manifiesto | Manifiesto de corrida |
| Contexto y tope de salida | Iguales en todas las condiciones | Entran en la huella del plan |
| Temperatura y muestreo | Iguales en todas las condiciones | Huella del plan |
| Semillas de ejecución | Lista fija, la misma para base y candidato | Huella del plan |
| Evaluador | Versión y huella por bytes (runtime, imagen, patches base) | Huella del evaluador |
| Catálogo y particiones | Hashes en el prerregistro | Comprobación de congelación |
| Presupuesto | Mismo tope de tokens, rondas y candidatos por ronda en C1 y C-abl | Configuración en el manifiesto |
| Perfil base | Mismo digest de partida en todas las campañas | Manifiesto |

**Si la generación no es reproducible bit a bit** (pendiente de H2.3): se mide la variación entre repeticiones idénticas en la baseline. Esa variación entra en el análisis como ruido, y el número de repeticiones se ajusta para que el error estándar por tarea sea aceptable. El protocolo no exige determinismo; exige saber cuánto ruido hay.

## 5. Tamaño y potencia

Antes de correr hay que saber qué efecto puede detectar el diseño. Cálculo aproximado, con supuestos explícitos:

- Sea *d* la diferencia por tarea entre C1 y C0 (promedio sobre repeticiones y semillas), con desviación típica *s* entre tareas.
- Con *n* tareas, el error estándar de la media es *s*/√*n*.
- Para detectar un efecto con potencia del 80 % y significación bilateral del 5 %, el efecto debe rondar 2,8 errores estándar.

| Tareas selladas (*n*) | *s* = 0,30 | *s* = 0,40 |
|---|---|---|
| 30 | ≈ 15 puntos | ≈ 20 puntos |
| 40 | ≈ 13 puntos | ≈ 18 puntos |
| 60 | ≈ 11 puntos | ≈ 14 puntos |

Lectura: con 30 tareas selladas el experimento solo detecta mejoras de unos 15 a 20 puntos porcentuales. Como referencia, Self-Harness reporta ganancias de 14 a 21 puntos en held-out sobre Terminal-Bench 2 ([arXiv:2606.09498](https://arxiv.org/abs/2606.09498)); un efecto de ese tamaño quedaría en el límite de lo detectable. Si el catálogo lo permite, conviene llevar la partición sellada a 40 o más.

*Por fijar con la baseline de H3:* el valor real de *s* y, con él, el tamaño final de la partición sellada. La tabla se recalcula y se copia al prerregistro.

Un resultado no significativo con este diseño **no** demuestra que no hay efecto; demuestra que, si lo hay, es menor que lo detectable.

## 6. Presupuesto de cómputo

Estimación para decidir si el diseño cabe en el equipo. Supuestos: 5 rondas, 2 candidatos por ronda, 3 repeticiones, 50 tareas en held-in más held-out.

| Concepto | Ejecuciones de tarea |
|---|---|
| Una evaluación (50 tareas × 3) | 150 |
| Una campaña: base + 5 rondas × 2 candidatos | ≈ 1.650 |
| C1 y C-abl, 3 semillas cada una | ≈ 9.900 |
| Partición sellada: 30 × 3 × 7 perfiles finales (C0 + 6) | 630 |
| **Total** | **≈ 10.500** |

A 45 segundos por ejecución serían unas 130 horas de GPU; a 20 segundos, unas 60. El tiempo real por tarea no se conoce: **se mide en H3**. Si no cabe, palancas por orden de preferencia:

1. Parada temprana por rondas sin aceptación (el bucle ya la tiene).
2. Dos repeticiones en la compuerta y tres solo en la medición sellada.
3. Menos rondas.
4. Menos tareas en held-in (no en la sellada).

Lo que se elija se escribe en el prerregistro. Reducir la partición sellada es la última opción, porque es la que da la potencia.

## 7. Procedimiento

1. **Congelar.** Registrar commits del núcleo y del conector, digest de la imagen, versión de DSH, hashes del catálogo y de las particiones, y el hash de este protocolo ya completado.
2. **Comprobar.** Ejecutar la comprobación previa; verificar la congelación contra el prerregistro.
3. **C0.** Evaluar el perfil base en held-in y held-out (para referencia) con las repeticiones fijadas.
4. **C1.** Tres campañas, una por semilla, desde el mismo perfil base. Guardar el perfil final de cada una.
5. **C-abl.** Tres campañas con las mismas semillas y presupuesto, sin compuerta.
6. **Medición sellada.** Evaluar el perfil base y los seis perfiles finales en la partición sellada, una sola vez cada uno, con las mismas semillas de ejecución.
7. **Cerrar.** Verificar que el presupuesto sellado quedó consumido como se planeó; exportar ledger, observaciones y eventos; calcular hashes de lo exportado.
8. **Analizar** según §8, sin añadir análisis decididos después de ver los datos (o marcándolos como exploratorios).
9. **Informar** con la plantilla de §11.

Una campaña interrumpida se reanuda desde el journal. Si no se puede reanudar, esa semilla se repite entera y la desviación se anota.

## 8. Análisis

### Principal (H-A)

- Para cada tarea sellada *i*: *d*ᵢ = tasa de éxito con los perfiles de C1 (promedio de semillas y repeticiones) − tasa con C0 (promedio de repeticiones).
- Estimación: la media de *d*ᵢ.
- Incertidumbre: intervalo de confianza al 95 % por remuestreo pareado (bootstrap) sobre tareas, con semilla fija.
- Contraste complementario: McNemar exacto sobre el resultado por tarea reducido a aprobado o no por mayoría de repeticiones.

Ambos procedimientos existen ya en `protocol/stats.ts` y tienen pruebas. El análisis por remuestreo sobre tareas respeta que las repeticiones de una misma tarea no son independientes; es la recomendación de Miller para evaluaciones de modelos ([arXiv:2411.00640](https://arxiv.org/abs/2411.00640)).

### Secundarios

- H-B: lo mismo, C1 frente a C-abl.
- H-C: inflación por semilla, con su intervalo.
- H-D: tokens por tarea del perfil final frente a C0.
- Descriptivos: tasa de aceptación, motivos de rechazo por regla, rondas hasta la primera aceptación, variación entre semillas.

Las comparaciones secundarias se corrigen por multiplicidad con Holm (también en `protocol/stats.ts`).

### Por semilla

Se reporta además el resultado de cada semilla por separado. Si una semilla mejora mucho y las otras no, eso se dice; no se esconde en el promedio.

## 9. Regla de decisión

Escrita antes de correr:

| Resultado | Conclusión |
|---|---|
| El límite inferior del intervalo al 95 % de H-A es mayor que 0 | Hay mejora. Se reporta su tamaño y su intervalo. |
| El intervalo incluye 0 | No concluyente. Se reporta el efecto mínimo detectable. |
| El límite superior es menor que 0 | El ciclo empeora. Se reporta igual. |

Los tres cierran el hito H5.

## 10. Controles contra fugas

Un resultado positivo solo vale si las tareas selladas no se filtraron. Controles, todos con comprobación:

| Control | Comprobación |
|---|---|
| El proponente solo recibe información de held-in | Prueba adversaria; raíces separadas ([08](08-seguridad-y-amenazas.md) §5) |
| Held-out llega al ciclo solo como decisión | Revisión del flujo de datos; prueba |
| La partición sellada tiene presupuesto de consultas | El almacén sellado rechaza una consulta de más |
| Identificadores opacos fuera del evaluador | Inspección de eventos y ledger |
| Canario en cada tarea reservada | Búsqueda del canario en perfiles finales, salida del proponente, ledger, eventos y trazas: cero apariciones |
| Las tareas no proceden de bancos públicos | Declaración de autoría en el catálogo |
| Quien diseña prompts del proponente no ajusta mirando resultados sellados | La medición sellada ocurre una sola vez, al final |

La idea de limitar y presupuestar el acceso a los datos de validación para que sigan siendo válidos viene de Dwork y colaboradores ([Science, 2015](https://doi.org/10.1126/science.aaa9375)).

## 11. Plantilla de informe del experimento

1. **Resumen.** Pregunta, diseño en dos líneas, resultado principal con intervalo, conclusión según la regla.
2. **Prerregistro.** Hash, fecha, y lista de desviaciones con su motivo.
3. **Entorno.** Manifiestos de corrida.
4. **Baseline.** Tasa de éxito de C0 por partición y variación entre repeticiones.
5. **Resultado principal.** Tabla por tarea sellada, media, intervalo, McNemar.
6. **Secundarios.** H-B, H-C, H-D, con corrección por multiplicidad.
7. **Por semilla.**
8. **Qué cambió.** Diffs de los perfiles finales, con el efecto esperado de cada cambio frente al medido.
9. **Costos.** Tokens y horas, por condición.
10. **Seguridad.** Denegaciones, intentos bloqueados, resultado de los controles de fuga.
11. **Amenazas a la validez** (§12), comentadas para este experimento.
12. **Datos.** Dónde están ledger, observaciones y eventos exportados, con sus hashes.

Cada afirmación del informe se etiqueta como **medida**, **inferida** o **no evaluada**.

## 12. Amenazas a la validez

| Amenaza | Qué limita | Qué se hace |
|---|---|---|
| Un solo modelo | No se puede generalizar a otros modelos | Decirlo; la transferencia queda como trabajo futuro |
| Un solo equipo y motor | Dependencia del entorno | Manifiesto completo |
| Tareas escritas por el mismo equipo que el sistema | Pueden favorecer sin querer lo que el ciclo sabe arreglar | Familias variadas; revisión de las tareas por alguien ajeno al ciclo antes de sellar |
| Catálogo pequeño | Potencia baja | Tabla de potencia; no concluir equivalencia |
| El defecto plantado de H3 se parece a los fallos reales | El control positivo podría inflar la confianza | El control no se cuenta como resultado |
| Generación no determinista | Ruido | Repeticiones; ruido medido en la baseline |
| Tres semillas | Estimación pobre de la variación entre campañas | Reportar por semilla; no afirmar estabilidad |
| El ejecutor sin subagentes | Lo medido no cubre harnesses con delegación | Decirlo como alcance |

## 13. Lo que este experimento no dirá

- Si la mejora se mantiene en otro modelo o en tareas de otro tipo.
- Si el ciclo es mejor que otros métodos publicados (para eso hace falta H6 y un diseño propio).
- Si el perfil resultante es mejor para el uso diario de una persona.

Son preguntas legítimas para después. El informe no debe sugerir respuestas a ellas.
