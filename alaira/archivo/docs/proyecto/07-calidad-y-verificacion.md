# 07 — Calidad y verificación

Cómo se comprueba que Alaira es un buen proyecto y no solo uno que compila. Complementa los criterios por etapa de [06](06-plan-de-etapas.md) con lo que vale siempre.

## 1. Qué cuenta como evidencia

El proyecto ya tiene una regla sana, escrita en el goal: no presentar documentación, dobles de prueba ni compilación como funcionalidad completa. Esta suite la formaliza en cuatro niveles.

| Nivel | Qué demuestra | Ejemplo | Se puede afirmar |
|---|---|---|---|
| **N0 Compila** | Los tipos encajan | `build:check` aprobado | "No se rompió la integración de tipos" |
| **N1 Probado con dobles** | La lógica es correcta con entradas controladas | El bucle acepta y rechaza con un proponente programado | "Implementado" |
| **N2 Integrado** | Funciona contra el recurso real, sin modelo | Runtime de DSH real con modelo simulado; Docker real | "Integrado con X" |
| **N3 Demostrado** | Funciona de extremo a extremo con modelo real, y hay recibo | Campaña de control en H3 | "Demostrado" |

Reglas:

- Cada afirmación de estado dice su nivel. "Listo" sin nivel no se acepta.
- Un recibo en `planificacion/evidencias/` incluye: fecha, commit de cada repositorio, comando, resultado, qué se omitió y por qué, y qué **no** demuestra.
- Una prueba omitida por falta de recurso (Docker, Git, GPU) se cuenta como omitida, nunca como aprobada.
- No se dan porcentajes de avance sin decir cómo se calcularon.
- Un resultado negativo o un bloqueo es evidencia válida y se registra igual.

## 2. Escenarios de calidad

Cada atributo de [01](01-vision-y-alcance.md) §5 con un escenario comprobable. Formato: estímulo → respuesta esperada → medida.

### Integridad de la evaluación

| # | Escenario | Medida |
|---|---|---|
| Q-I1 | Un candidato incluye un archivo fuera de las superficies editables | Rechazado antes de evaluarse; R4 en el ledger |
| Q-I2 | El proponente intenta leer una tarea de held-out o sellada | Falla; queda un `invariant.violation` |
| Q-I3 | Cambia el modelo servido a mitad de campaña | La evaluación se corta con error de deriva; no hay decisión |
| Q-I4 | Se compara una base y un candidato evaluados con distinto tope de tokens | La compuerta los trata como no comparables; R1 |
| Q-I5 | Falta el uso de tokens de una llamada | Costo incompleto; R3 rechaza |
| Q-I6 | Se consulta dos veces el mismo checkpoint sellado | La segunda se rechaza; el presupuesto no se recupera |

### Seguridad y contención

| # | Escenario | Medida |
|---|---|---|
| Q-S1 | Código de un candidato intenta abrir una conexión de red | Falla dentro del contenedor |
| Q-S2 | Intenta leer un archivo del anfitrión | Falla |
| Q-S3 | Un runtime no termina | Se mata al vencer el tiempo; contenedor destruido; limpieza confirmada |
| Q-S4 | Se altera un registro del ledger en disco | Al abrir, el ledger se declara no confiable y no se promueve nada |

### Reproducibilidad

| # | Escenario | Medida |
|---|---|---|
| Q-R1 | La misma evaluación dos veces con la misma semilla | Mismos resultados por tarea, o variación dentro del margen medido en la baseline |
| Q-R2 | Otra persona recibe el manifiesto de una corrida | Puede repetirla o identificar exactamente qué le falta |
| Q-R3 | Se reanuda una campaña interrumpida | Mismas decisiones que sin interrupción |

### Trazabilidad

| # | Escenario | Medida |
|---|---|---|
| Q-T1 | Se pregunta por qué está activo un perfil | `explain` devuelve el linaje completo sin huecos |
| Q-T2 | Se cierra un hito | Cada criterio tiene evidencia enlazada en la matriz |

### Independencia de DSH

| # | Escenario | Medida |
|---|---|---|
| Q-D1 | Sale una versión nueva de DSH | La suite de conformidad dice si sirve; el núcleo no cambia |
| Q-D2 | Se instala el núcleo en un equipo sin DSH | Sus pruebas pasan |
| Q-D3 | Se fusiona upstream en el fork | Ningún conflicto en `packages/core`, `packages/llm/llm` ni `packages/api` |

### Mantenibilidad

| # | Escenario | Medida |
|---|---|---|
| Q-M1 | Se añade un proponente nuevo | Ningún archivo del bucle ni de la compuerta cambia |
| Q-M2 | Alguien nuevo corre las pruebas del núcleo | Un comando, sin instalar nada además de Node; termina en menos de dos minutos |
| Q-M3 | Se introduce un import que viola las capas | El verificador falla el cambio |

### Costo y uso

| # | Escenario | Medida |
|---|---|---|
| Q-C1 | Una campaña alcanza su presupuesto de tokens | Se detiene en el siguiente punto seguro y lo registra |
| Q-C2 | La GPU está ocupada por el producto | La campaña no arranca y dice por qué |
| Q-U1 | Una persona lanza una campaña de demostración | Lo logra siguiendo la documentación, sin leer código |

## 3. Puertas de calidad

### En cada cambio (rápidas, automáticas)

1. `check-imports` y verificador de capas.
2. Tipos estrictos del núcleo.
3. Pruebas del núcleo (dominio, contrato, aplicación).
4. Lint y formato.
5. Sincronía de declaraciones de tipos.
6. En el fork: hooks existentes (pares de traducción, lint, espacios, metadatos de proveedores).

### Antes de fusionar a la rama principal

7. Pruebas de integración con Docker y Git.
8. Suite de conformidad contra las versiones soportadas de DSH.
9. `build:artifacts` y `build:check` del fork; pins de integridad al día.
10. Pruebas adversarias.

### Antes de una corrida con modelo real

11. Comprobación previa de campaña (`doctor`).
12. Manifiesto de corrida escrito.
13. Para H5: verificación de congelación contra el prerregistro.

### Antes de una entrega

14. Instalación limpia y actualización probadas.
15. Documentación de operación revisada.
16. Informe de deuda conocida.

## 4. Tabla de salud del proyecto

Indicadores que se revisan al cerrar cada etapa. No son objetivos para maximizar; son señales.

| Indicador | Cómo se mide | Valor sano | Hoy (2026-11-16) |
|---|---|---|---|
| Dependencias externas del núcleo | `check-imports` | 0 | 0 |
| Violaciones de capa | Verificador de capas | 0 | Sin medir (verificador propuesto) |
| Archivos del fork modificados en las tres áreas | `git diff --stat` | 0 | 20 |
| Pruebas del núcleo | `node --test` | Todas pasan; omitidas con motivo | Pasan; 9 omitidas por Docker o Git, según el goal |
| Pruebas inestables | Registro de inestables | 0 abiertas | Al menos 2 conocidas en el fork: exceden el tiempo bajo carga y pasan aisladas |
| Implementaciones sin suite de contrato | Recuento | 0 | Todas (la suite no existe aún) |
| Criterios de hitos cerrados sin evidencia | Matriz de trazabilidad | 0 | Sin medir (matriz propuesta) |
| Evaluaciones con costo incompleto en una campaña | Eventos | 0 | Todas las del evaluador SDK, por diseño hasta cerrar H2.4 |
| Cambios sin commit al cerrar una sesión | `git status` | 0 | Había trabajo sin commit en `alaira-core` al escribir esto |
| Mejoras demostradas con modelo real | Recibos N3 | Al menos el control positivo de H3 | 0 |

## 5. Pruebas inestables

Una prueba que a veces falla sin cambio de código erosiona la confianza en todas.

- Cada prueba inestable se anota con fecha, síntoma y causa probable.
- No se sube el tiempo límite sin entender por qué tarda. Si la causa es contención de recursos al correr todo junto, se arregla la ejecución (menos paralelismo para esas suites), no la prueba.
- Una prueba inestable no se desactiva: se aísla en un grupo propio que también se ejecuta.

## 6. Revisión

Cada cambio lo revisa alguien distinto de quien lo escribió —persona o agente con contexto limpio— con la lista de [03](03-principios-de-diseno.md) §7. Para cambios en la compuerta, el evaluador, las particiones, el ledger o el aislamiento, la revisión incluye además:

- ¿Puede este cambio hacer que se acepte algo que antes se rechazaba? Si es así, ¿hay una prueba que muestre exactamente qué?
- ¿Cambia la huella del evaluador? Debe cambiar si cambia el comportamiento.
- ¿Hay una prueba adversaria para el camino nuevo?

## 7. Errores que este proyecto ya conoce

Lecciones del propio historial, para no repetirlas:

| Error | Dónde pasó | Regla que lo evita |
|---|---|---|
| Decir "el código está, solo faltan las puertas" cuando faltaban conexiones | Reporte del 11-nov, §1 | Niveles de evidencia de §1 |
| Código de semanas sin commit, solo en un stash | Estado al 15-nov | Definición de terminado: sin cambios sin commit |
| Un pin de integridad desactualizado tras reconstruir | Varias veces | La reconstrucción y el re-fijado van en el mismo paso, con prueba |
| Una hipótesis presentada como causa (el layout de `node_modules`) que resultó falsa | 15-nov | Distinguir "creo" de "comprobé" en cada reporte |
| Un piloto con un modelo incapaz (contexto de 256 tokens) contado como intento de baseline | 12-nov | La comprobación previa valida que el modelo puede con las tareas |
| Documentos de estado que se contradicen | `TASK-PLAN` frente a `GOAL-VIGENTE` | Una sola fuente de estado: el goal |

## 8. Cómo saber si es un buen proyecto

Preguntas de cierre. Si todas tienen un "sí" con evidencia, lo es.

1. ¿Puede alguien ajeno repetir el experimento con el manifiesto y obtener una conclusión compatible?
2. ¿Se puede explicar cada perfil activo hasta el fallo que lo motivó?
3. ¿Han fracasado todos los ataques preparados contra la evaluación?
4. ¿Se puede actualizar DSH sin tocar el núcleo?
5. ¿Las pruebas del núcleo corren en minutos sin instalar nada?
6. ¿Cada afirmación del informe final distingue lo medido de lo inferido?
7. ¿Están escritos los resultados negativos y las limitaciones?
8. ¿Puede una persona nueva lanzar una campaña con la documentación?
