# 01 — Visión y alcance

## 1. Qué es Alaira

Alaira es un sistema que mejora el *harness* de un agente de IA manteniendo fijo el modelo. El harness es todo lo que rodea al modelo: instrucciones del sistema, habilidades (skills), herramientas, reglas de seguridad (guards), verificadores y la forma de coordinarlos.

El sistema propone cambios pequeños al harness, los prueba en aislamiento contra tareas con respuesta verificable y conserva solo los que demuestran mejorar sin empeorar nada. Cada cambio conservado se puede deshacer.

Alaira **no** entrena ni ajusta los pesos del modelo. Tampoco se modifica a sí mismo sin límites: las tareas, la regla de aceptación y los controles de seguridad quedan fuera de lo que el optimizador puede tocar.

## 2. Para quién y para qué

| Persona | Necesidad | Lo que Alaira le da |
|---|---|---|
| Quien usa un modelo local en su equipo | Que el agente rinda más con el modelo que ya tiene, sin enviar datos fuera | Un perfil de harness ajustado a ese modelo, con evidencia de que mejora |
| Quien investiga harnesses | Comparar métodos de mejora con rigor | Un banco de pruebas con particiones, regla de aceptación fija, costos y registro auditable |
| Quien mantiene el producto | Poder actualizar DeepSeek Harness sin rehacer el trabajo | Un núcleo independiente y un conector delgado |

## 3. Objetivo verificable

El objetivo activo está en `planificacion/GOAL-RSI-HIBRIDO-2026-11-15.md`. En una frase:

> Demostrar, en Windows y con un modelo local fijo, que el ciclo produce un perfil del harness que supera al harness base en una partición sellada, con el ciclo viviendo fuera del fork de DeepSeek Harness.

El objetivo se cierra con un resultado válido, sea positivo o negativo. Solo se afirma "mejora" si los datos la respaldan según el [protocolo experimental](09-protocolo-experimental.md).

## 4. Qué entra y qué no

### Entra

- Mejorar prompts, skills, herramientas con pruebas, guards, verificadores y perfiles por modelo.
- Evaluar candidatos en aislamiento, con las mismas tareas, repeticiones, semillas y tope de costo que el harness base.
- Aceptar o rechazar con una regla fija (R1–R5) y registrar cada decisión en un ledger que solo admite añadir.
- Desplegar el perfil aceptado de forma atómica y poder volver a cualquier versión anterior.
- Funcionar en Windows con modelos locales, sin Python y sin conexión una vez descargados los pesos.
- Dejar que un proponente externo (por ejemplo Hermit, o un grafo de LangGraph) sugiera cambios, siempre que pasen por la misma regla.

### No entra

- Entrenar, ajustar o destilar pesos.
- Que el optimizador edite sus propias tareas, verificadores, regla de aceptación, presupuestos, permisos o registros.
- Mejora continua en producción con datos de usuarios: las campañas corren sobre un catálogo de tareas propio.
- Aprendizaje conjunto de varios agentes.
- Control remoto por Tailscale y la validación del proveedor DeepSeek oficial: siguen aplazados (ver `GOAL-VIGENTE.md`).
- Garantizar que una mejora medida en un modelo se traslada a otro.

## 5. Atributos de calidad, en orden de prioridad

Cuando dos atributos chocan, gana el que está más arriba.

1. **Integridad de la evaluación.** Un candidato no puede influir en cómo se le evalúa ni ver las tareas reservadas. Sin esto, ningún resultado significa nada.
2. **Seguridad y contención.** El código propuesto por un modelo corre confinado; el daño posible está acotado.
3. **Reproducibilidad.** Dos corridas con el mismo modelo, tareas, semillas y presupuesto son comparables, y el sistema detecta cuándo no lo son.
4. **Trazabilidad.** Para cada perfil activo se puede reconstruir qué falló, qué se propuso, qué se midió y por qué se aceptó.
5. **Independencia de DeepSeek Harness.** Actualizar DSH no obliga a reescribir el núcleo.
6. **Mantenibilidad.** Módulos pequeños, dependencias en una sola dirección, pruebas rápidas.
7. **Costo y rendimiento.** Una campaña cabe en el presupuesto de un equipo con una GPU de 4 GB.
8. **Experiencia de uso.** Una persona puede lanzar una campaña y entender el resultado sin leer código.

Cada atributo tiene escenarios medibles en [07 — Calidad y verificación](07-calidad-y-verificacion.md) §2.

## 6. Restricciones

| Restricción | Origen |
|---|---|
| Windows como plataforma principal; GPU NVIDIA RTX 2050 de 4 GB, sin usar la gráfica integrada en silencio | `idea.md`, goal |
| Telemetría y envío de sesiones apagados por defecto | Decisión del usuario |
| La automejora está desactivada por defecto (`alaira.selfImproving.enabled = false`) | Goal |
| Sin Python como requisito; Python solo en integraciones opcionales dentro de un contenedor | ADR-D3 |
| Núcleo sin dependencias de DSH ni de paquetes npm | ADR-D3, H1 |
| No modificar `packages/core`, `packages/llm/llm` ni `packages/api` del fork | Goal, H2 |
| Sesiones, carpetas de configuración y pesos del usuario no se tocan | Goal |
| Licencia MIT y atribución de DeepSeek Harness | `UPSTREAM.md` |
| Sin publicar a remotos ni crear cuentas | Goal |

## 7. Qué significa "producto terminado"

El goal actual termina en un experimento. Un producto usable necesita además lo siguiente, que el [plan de etapas](06-plan-de-etapas.md) recoge como etapas E7–E9:

1. Una entrada estándar para lanzar, pausar y reanudar una campaña (línea de comandos y panel).
2. Un informe legible por campaña: qué cambió, cuánto costó, qué se aceptó y por qué.
3. Instalación reproducible y actualización sin pérdida de datos.
4. Observabilidad utilizable: eventos, trazas y métricas consultables sin leer SQLite a mano.
5. Documentación de operación y de recuperación ante fallos.

## 8. Supuestos que hay que vigilar

| Supuesto | Qué pasa si falla | Cómo se detecta |
|---|---|---|
| El protocolo SDK de DSH se mantiene razonablemente estable | El conector hay que adaptarlo en cada versión | Suite de conformidad por versión (06, H2) |
| El SDK expone lo necesario para fijar semilla y temperatura | No hay generación reproducible por esa vía | La evidencia de H2 ya indica que `initialize` no los recibe; ver 06 §H2 |
| Un modelo de 4 GB puede resolver parte de las tareas y también fallar parte | Sin margen de mejora no hay experimento | Baseline de H3: ni 0 % ni 100 % |
| 80 tareas bastan para detectar el efecto buscado | Resultado no concluyente | Análisis de potencia en 09 §5 |
| Docker Desktop está disponible en el equipo | No hay aislamiento real para candidatos | Comprobación previa de cada campaña |
