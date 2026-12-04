# 12 — Plantilla de prerregistro

Documento que se completa y se congela **antes** de la primera corrida de H5. Su hash SHA-256 se registra en `planificacion/evidencias/` con fecha. Después no se edita: cualquier cambio va en una enmienda fechada, con su motivo, y el informe final lista todas las enmiendas.

Los campos entre corchetes se rellenan. El método está explicado en [09](09-protocolo-experimental.md); aquí solo se fijan los valores.

---

## Prerregistro del experimento Alaira H5

**Fecha de congelación:** [AAAA-MM-DD]
**Responsable:** [nombre]
**Hash de este documento:** [se calcula al congelar y se registra aparte]

### 1. Pregunta

Con el modelo fijo, ¿el perfil producido por el ciclo de Alaira resuelve más tareas de la partición sellada que el harness base?

### 2. Hipótesis

| Id | Enunciado | Tipo |
|---|---|---|
| H-A | El perfil final de C1 supera a C0 en la partición sellada | Principal, confirmatoria |
| H-B | C1 supera a C-abl en la partición sellada | Secundaria |
| H-C | La ganancia en held-out excede a la ganancia en la sellada | Secundaria |
| H-D | El costo por tarea del perfil final no supera (1 + ρ) veces el de C0 | Secundaria |

### 3. Entorno congelado

| Elemento | Valor |
|---|---|
| Modelo (archivo y SHA-256) | [ ] |
| Motor y versión | [ ] |
| Dispositivo | [NVIDIA GeForce RTX 2050] |
| Ventana de contexto | [ ] |
| Tope de tokens de salida | [ ] |
| Temperatura y muestreo del ejecutor | [ ] |
| Temperatura del proponente | [ ] |
| `alaira-core` (commit) | [ ] |
| Conector / fork (commit) | [ ] |
| Versión de DSH | [ ] |
| Imagen Docker de evaluación (digest) | [ ] |
| Versión y huella del evaluador | [ ] |
| Perfil base (digest) | [ ] |

### 4. Tareas

| Elemento | Valor |
|---|---|
| Hash del catálogo | [ ] |
| Número de tareas y familias | [ ] |
| Semilla de partición | [ ] |
| Hash de las particiones | [ ] |
| Tamaños: held-in / held-out / sellada | [ ] / [ ] / [ ] |
| Tasa de éxito de la baseline (por partición no sellada) | [ ] |
| Desviación entre tareas observada en la baseline (*s*) | [ ] |

### 5. Diseño

| Parámetro | Valor |
|---|---|
| Condiciones | C0, C1, C-abl |
| Semillas del proponente | [ ], [ ], [ ] |
| Semillas de ejecución | [ ] |
| Repeticiones por tarea en la compuerta | [ ] |
| Repeticiones por tarea en la medición sellada | [ ] |
| Rondas máximas | [ ] |
| Candidatos por ronda | [ ] |
| Parada por rondas sin aceptación | [ ] |
| Techo de costo ρ | [ ] |
| Presupuesto de tokens por campaña | [ ] |
| Presupuesto de consultas selladas | [ ] |
| Proponente (tipo y versión) | [ ] |
| Subagentes en el ejecutor | [desactivados] |

### 6. Potencia

| Elemento | Valor |
|---|---|
| Efecto mínimo detectable con potencia 80 % y α = 0,05 bilateral | [ ] puntos |
| Cómo se calculó | [fórmula y valor de *s*] |

### 7. Presupuesto de cómputo

| Elemento | Valor |
|---|---|
| Tiempo medio por ejecución de tarea, medido | [ ] s |
| Ejecuciones previstas | [ ] |
| Horas de GPU previstas | [ ] |
| Horas disponibles | [ ] |

### 8. Análisis

**Principal.** Para cada tarea sellada, diferencia entre la tasa de éxito con los perfiles finales de C1 (promedio de semillas y repeticiones) y la de C0. Media de las diferencias, intervalo de confianza al 95 % por remuestreo pareado sobre tareas con [ ] remuestreos y semilla [ ]. Contraste complementario: McNemar exacto por tarea.

**Secundarios.** H-B, H-C y H-D con el mismo procedimiento; corrección de Holm sobre los tres.

**Descriptivos.** Resultado por semilla; tasa de aceptación; rechazos por regla; rondas hasta la primera aceptación; tokens por papel.

**Exclusiones.** Una ejecución se excluye solo si [criterio objetivo, por ejemplo: el evaluador reportó error de infraestructura antes de llamar al modelo]. Las exclusiones se cuentan y se reportan. Una tarea con ejecuciones incompletas cuenta como fallo para la condición afectada.

### 9. Regla de decisión

| Resultado de H-A | Conclusión |
|---|---|
| Límite inferior del intervalo al 95 % mayor que 0 | Hay mejora |
| El intervalo incluye 0 | No concluyente; se reporta el efecto mínimo detectable |
| Límite superior menor que 0 | El ciclo empeora |

### 10. Controles de fuga

- [ ] Raíces del evaluador y del proponente separadas, con prueba aprobada el [fecha].
- [ ] Canario en cada tarea reservada.
- [ ] Presupuesto sellado configurado en [ ] consultas.
- [ ] Exportadores de red: [apagados / destino].
- [ ] Nadie del equipo del proponente ha abierto las tareas selladas desde [fecha de sellado].

### 11. Qué se reportará pase lo que pase

- El resultado principal con su intervalo, sea cual sea.
- El resultado por semilla.
- Las desviaciones respecto a este documento.
- Los controles de fuga y su resultado.
- Las limitaciones de [09](09-protocolo-experimental.md) §12.

### 12. Lo que queda fuera

Transferencia a otros modelos, comparación con otros métodos, valor para el uso diario.

---

## Enmiendas

| Fecha | Qué cambió | Motivo | ¿Antes o después de ver datos de H5? |
|---|---|---|---|
| | | | |
