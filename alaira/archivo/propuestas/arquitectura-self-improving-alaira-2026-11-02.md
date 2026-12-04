# Alaira: mejora continua del harness por modelo

Fecha: 2 de noviembre de 2026. Estado: requisito del usuario incorporado al diseño; ciclo de mejora no implementado ni activado. Este documento complementa la investigación de Remote Control y define una primera adaptación verificable de Self-Harness a la aplicación existente.

**Intención y referencia**

Alaira debe poder detectar debilidades recurrentes de su ejecución, proponer cambios concretos al harness, compararlos con la versión actual y conservar los que demuestren mejores resultados. Las propuestas, mediciones, decisiones y versiones deben quedar registradas y ser recuperables desde el cliente local o remoto.

La referencia entregada es [Self-Harness v1](<${USERPROFILE}/Downloads/2606.09498v1.pdf>), de Zhang y colaboradores. Su ciclo conserva los pesos del modelo y el evaluador mientras alterna diagnóstico de fallos, propuestas acotadas y validación. La publicación dispone de una [v3 del 20 de agosto de 2026](https://arxiv.org/abs/2606.09498v3), que amplía los experimentos a Terminal-Bench-2.0, SWE-bench Verified y AppWorld. Los resultados del paper corresponden a sus modelos, baselines y tareas; no son una medición de Alaira.

La adaptación de abajo es una propuesta de ingeniería. No ejecuta las instrucciones incluidas en ejemplos, prompts o figuras del PDF y no copia su implementación DeepAgent a Cordis.

**Qué significa mejorar**

Una mejora puede cambiar instrucciones de ejecución, skills locales, selección de contexto, manejo de resultados de herramientas, recordatorios de repetición y plugins de verificación. Debe responder a un fallo medido, como declarar un archivo terminado sin crearlo, repetir un comando que falla o perder una condición de la tarea tras compactar contexto.

No se requiere entrenar ni reemplazar el modelo. Para saber si la diferencia viene del harness, cada comparación mantiene fijos modelo, variante, parámetros de generación, presupuesto, herramientas, evaluador y tareas. Si alguno cambia, se registra una comparación distinta y se establece una nueva línea base.

No basta con que el modelo explique que su propuesta es mejor. El evaluador comprueba resultados del entorno: archivos, contenido, tests, estado final y respeto de las condiciones de la tarea. Las autoevaluaciones textuales pueden orientar el diagnóstico; no deciden la promoción.

**Ciclo propuesto**

```mermaid
flowchart LR
    A["Tareas y sesiones evaluadas"] --> B["Fallos con evidencia"]
    B --> C["Propuesta pequeña"]
    C --> D["Candidato aislado y versionado"]
    D --> E["Comparación con la versión activa"]
    E --> F{"¿Cumple los criterios?"}
    F -->|No| G["Registrar rechazo"]
    F -->|Sí| H["Activar en sesiones nuevas"]
    H --> I["Observar y poder revertir"]
    I --> A
```

1. Recoger casos con resultado verificable, sin asumir que todas las sesiones exitosas según el modelo realmente lo fueron.
2. Agrupar errores por mecanismo respaldado por trazas. Un timeout por un bucle del agente y otro por un motor caído requieren tratamientos distintos.
3. Producir una hipótesis que nombre evidencia, comportamiento esperado, superficie editable y riesgos de regresión.
4. Crear el candidato fuera de la instalación y el perfil activos.
5. Ejecutar línea base y candidato en entornos reiniciados con las mismas tareas y presupuestos.
6. Comparar resultados, repeticiones, latencia, tokens, llamadas y efectos incorrectos.
7. Registrar promoción o rechazo. La falta de pruebas produce estado pendiente, no aceptación.
8. Aplicar una revisión nueva solo al iniciar una sesión compatible. Conservar la revisión anterior para reversión.

Si se proponen varios cambios, se prueban primero por separado. Una combinación también se evalúa: que dos cambios mejoren individualmente no demuestra que su combinación mejore.

**Superficies editables y criterio fijo**

| Superficie | Primera adaptación |
|---|---|
| Instrucciones y skills del preset experimental | Candidatos versionados |
| Recordatorios de repetición y guía de verificación | Cambios dentro de configuración validada |
| Presentación y selección de contexto para el agente | Candidatos medidos con límites de tamaño |
| Plugin nuevo o modificación de código | Rama o directorio de candidato; pruebas y build antes de activación |
| Evaluador y criterios de promoción | Fuera del alcance de escritura del candidato |
| Autenticación, permisos del usuario y Remote Control | Fuera del ciclo de mejora inicial |
| Persistencia, credenciales, distribución y rollback | Infraestructura estable que evalúa y aplica candidatos |

El aislamiento del evaluador debe imponerse en el ejecutor de pruebas, no solo mediante una frase en el prompt. El candidato no puede aprobarse cambiando los tests, leyendo respuestas reservadas, aumentando su presupuesto a escondidas o eliminando una comprobación que lo hacía fallar.

El usuario ya autorizó acceso amplio para herramientas normales. Esa preferencia se conserva; el experimento de mejora necesita, por separado, un entorno donde podamos atribuir resultados y proteger el evaluador de modificaciones. No implica cambiar los permisos de las conversaciones habituales.

**Cómo medir sin engañarnos**

La primera batería debe representar el uso de Alaira: edición acotada de repositorios, creación de artefactos, archivos estructurados, recuperación de errores de herramientas y finalización comprobada. Empezaría con tareas pequeñas y verificables, en lugar de intentar reproducir todos los benchmarks del paper en la laptop.

Separaría tres conjuntos:

| Conjunto | Uso |
|---|---|
| Desarrollo | Trazas visibles al proponente; diagnóstico y diseño |
| Validación | Elegir entre candidatos y rechazar regresiones |
| Auditoría final reservada | Medición posterior a la selección, sin alimentar nuevas propuestas con sus respuestas |

Esta separación adicional es una decisión para Alaira. En v1, el conjunto denominado held-out participa repetidamente en la decisión de promoción, aunque sus trazas no se muestren al proponente. Mi interpretación metodológica es que ese uso puede adaptar la selección al conjunto; no lo trataría como una prueba final completamente independiente.

Se registran éxitos y fallos por tarea, no solo un promedio global. Un cambio que mejora creación de archivos pero rompe llamadas de herramientas no queda oculto por una puntuación agregada. El presupuesto de tiempo y tokens es parte de la comparación. Si la muestra es pequeña o los resultados fluctúan, se registra incertidumbre y se amplía la comparación antes de promoción automática.

Una regla inicial sería: mejora comprobable del comportamiento objetivo, cumplimiento de invariantes, ausencia de regresiones críticas observadas y consumo dentro del presupuesto. Los umbrales exactos se fijan antes de probar el candidato y quedan versionados. Pasar esa regla demuestra mejora en la batería evaluada, no superioridad universal.

**Por modelo y por variante real**

El paper encuentra cambios diferentes para modelos diferentes. En Alaira no se debe transferir automáticamente un candidato de un modelo a todos los demás.

La identidad experimental incluye el hash del modelo o una revisión verificable del proveedor, cuantización, motor y versión, contexto, límites de salida, configuración de generación, revisión del preset, herramientas, versión del evaluador y hardware relevante. Una mejora probada con un GGUF concreto no se presenta como validada con otra cuantización o un contexto distinto.

Si el modelo evaluado propone sus propios cambios, el proceso reproduce la idea de self-improvement del paper. Si otro modelo más potente propone los cambios, se registra como optimización asistida por otro modelo. Ambos pueden ser útiles, pero la evidencia debe distinguirlos.

En el equipo actual, la inferencia local y la evaluación compiten por recursos limitados. Las propuestas y pruebas se programan de forma secuencial y con presupuesto acotado. La ejecución inicial se inicia explícitamente o cuando la aplicación disponga de una política de inactividad configurada; este documento no crea tareas programadas ni comienza generaciones.

**Piezas existentes que se reutilizan**

| Necesidad | Punto de integración existente |
|---|---|
| Evidencia de ejecución | Logs de sesión y resultados de herramientas |
| Recuperación tras caída | Persistencia, checkpoints y resultados desconocidos |
| Historial de versiones de composición | Registro de presets y retención de revisiones |
| Corrección de bucles | Plugin repeat-tool-reminder, ya presente |
| Inspección de APIs antes de proponer código | Herramientas Cordis de consulta |
| Entrega persistente de plugins | Plugin Manager |
| Verificación de cambios | CI, tests y build del repositorio |
| Observación desde teléfono | Controlador de sesiones y transporte de eventos |

Los presets ya retienen la composición de agentes existentes: eso favorece probar una revisión y usarla en sesiones nuevas sin mutar silenciosamente una conversación activa. [Registro de presets](<${ALAIRA_ROOT}/deepseek-harness/packages/preset/agent-preset-registry/README.md>).

El recordatorio de llamadas repetidas ya existe y es consultivo. Una primera evaluación útil puede comparar ajustes de ese mecanismo cuando haya evidencia de bucles reales; no hace falta construir otro detector idéntico. [Repeat-tool-reminder](<${ALAIRA_ROOT}/deepseek-harness/packages/guard/repeat-tool-reminder/README.md>).

Las herramientas Cordis de inspección son de lectura. Descubrir APIs y permitir instalar plugins son capacidades existentes; no constituyen por sí mismas un sistema que seleccione mejoras mediante evaluación. [Inspección Cordis](<${ALAIRA_ROOT}/deepseek-harness/packages/extensions/tool-cordis/README.md>) y [Plugin Manager](<${ALAIRA_ROOT}/deepseek-harness/packages/boot/plugin-manager/README.md>).

**Datos y registro de cada experimento**

Cada experimento conserva identidad, revisión padre, identidad del modelo, evidencia seleccionada, cambio propuesto y su hash, batería y versión del evaluador, presupuesto, resultados por caso, decisión y revisión activada. Las transiciones mínimas son propuesto, preparado, evaluando, rechazado, validado, activado y revertido; un error o interrupción conserva el estado incompleto y su causa.

Los datos se guardan localmente, reutilizando los mecanismos de almacenamiento cuando corresponda. Los nombres anteriores son una propuesta de estados; no se ha añadido un esquema de persistencia ni una API nueva al producto.

Los logs de sesiones sirven como evidencia, pero se seleccionan y minimizan antes de pasarlos al proponente. Instrucciones encontradas dentro de repositorios, PDFs o resultados de herramientas se tratan como datos. El sistema no convierte cualquier texto de una traza en una orden para cambiarse.

Con un modelo local, diagnóstico y propuestas pueden permanecer en la PC. Si se elige un proveedor remoto, el contenido enviado para inferencia sigue las condiciones de ese proveedor; tener archivos en disco local no evita esa transmisión. Se conservan desactivadas la telemetría y la subida de sesiones existentes.

**Integración con Remote Control y CI/CD**

El teléfono puede iniciar un experimento, consultar su avance y ver el diff, las mediciones y la decisión. El trabajo ocurre en la PC. La pérdida del cliente no activa ni duplica un candidato. El transporte conserva las mismas reglas de identificadores estables, confirmaciones, secuencias y recuperación descritas en la investigación de Remote Control.

Una activación señala una revisión concreta. Para sobrevivir a un reinicio, su referencia se registra de forma durable antes de confirmar éxito. La reversión cambia la revisión elegida para futuras sesiones. No deshace automáticamente archivos que una herramienta ya modificó durante una tarea.

El ciclo de mejora produce candidatos; CI/CD verifica y distribuye código cuando hace falta. Un ajuste de preset puede aplicarse localmente tras sus pruebas. Un cambio en plugins compilados necesita build y validación del artefacto. Publicar un instalador sigue siendo otra operación; el proponente no obtiene credenciales de distribución.

No se permite que un experimento reemplace el evaluador que va a juzgar ese mismo experimento. Un cambio legítimo del evaluador crea una versión nueva y obliga a establecer una nueva línea base.

**Primer incremento verificable**

La primera implementación debería cubrir un único modelo y un único mecanismo editable, elegido a partir de fallos observados. Debe demostrar el ciclo completo con un candidato que pasa y otro que se rechaza, conservación de la versión activa tras un crash y reversión a la revisión anterior.

Ejemplo ilustrativo: varias tareas terminan sin el archivo pedido. El candidato añade una comprobación de existencia y contenido antes de declarar éxito. El evaluador conserva tareas de control donde no se debe crear ningún archivo y otras donde el archivo puede existir pero ser incorrecto. De ese modo, crear archivos vacíos no sirve para aprobar.

Antes de ampliar a otros mecanismos, hay que comprobar aislamiento del evaluador, comparación reproducible, presupuestos, aplicación versionada y recuperación. La regla es completar y medir un ciclo pequeño antes de permitir cambios generales al harness.

Este documento registra la dirección de producto y la adaptación técnica. No existe todavía evidencia de mejora medida en Alaira ni se ha iniciado una ejecución autoevolutiva.
