# Memoria, búsqueda y coste en Alaira

Esta revisión complementa [Evolución](EVOLUCION.md). Las cifras de los artículos son resultados publicados en tareas y modelos diferentes. No se pueden ordenar como si fueran una única competición.

## Qué trasladar y qué medir

| Fuente y evidencia | Aplicación y límite |
| --- | --- |
| [The Bitter Lesson](http://www.incompleteideas.net/IncIdeas/BitterLesson.html), Sutton | Hipótesis de diseño. Invertir en búsqueda y aprendizaje escalables. Comparar solicitudes mínimas y completas a presupuesto fijo, sin codificar la respuesta de cada tarea en el controlador. El ensayo no fija un umbral de promoción. |
| [ReAct](https://arxiv.org/abs/2210.03629), §4 | Intercalar acciones con observaciones mejoró ALFWorld y WebShop frente a las bases del artículo. Medir tareas resueltas por llamada y errores de herramienta. Más pasos también consumen contexto. |
| [Reflexion](https://arxiv.org/abs/2303.11366), experimentos de decisión y programación | Memoria verbal entre intentos, 130/134 tareas ALFWorld con ReAct. Comparar edición y puntuación frente a diagnóstico depurado. Una reflexión equivocada puede reforzar un error. |
| [Voyager](https://arxiv.org/abs/2305.16291), figura 9 | Currículo, biblioteca ejecutable y realimentación en Minecraft. Separar el efecto de recuperar habilidades del de aumentar intentos. Verificar cada habilidad en tareas nuevas antes de retenerla. |
| [Tree of Thoughts](https://arxiv.org/abs/2305.10601), juego del 24 | Explorar y puntuar ramas alcanzó 74% frente al 4% de la cadena de razonamiento del estudio. Comparar ancho y profundidad con igual coste total, incluyendo selección y descartes. |
| [SWE-agent](https://arxiv.org/abs/2405.15793), evaluación y ablaciones de interfaz | 12,47% en 2294 tareas de SWE-bench con GPT-4 Turbo. La interfaz de edición y la información que vuelve al modelo importan. Medir errores de lectura y bucles además del tamaño de la solicitud. |
| [FunSearch](https://www.nature.com/articles/s41586-023-06924-6) | Evoluciona funciones puntuables en problemas de conjuntos y empaquetado. Separar generador y verificador. Un evaluador incompleto favorece atajos. |
| [AlphaEvolve](https://storage.googleapis.com/deepmind-media/DeepMind.com/Blog/alphaevolve-a-gemini-powered-coding-agent-for-designing-advanced-algorithms/AlphaEvolve.pdf), §3.1, y [OpenEvolve](https://github.com/algorithmicsuperintelligence/openevolve) | El primero encontró una multiplicación compleja de matrices 4×4 con 48 multiplicaciones escalares. El segundo implementa islas y MAP-Elites. Ensayar diversidad por superficie y coste solo si el archivo reciente repite parches. Contar toda evaluación. |
| [Meta-Harness](https://arxiv.org/abs/2603.28052) y [adaptador de Hermit](https://github.com/Infini-AI-Lab/hermit/blob/main/docs/methods/meta_harness_adapter.md) | El artículo compara trazas frente a puntuaciones y resúmenes. Hermit conserva archivos, notas por tarea y trazas, encola candidatos y selecciona por media de búsqueda. Aquí solo se proyectan parches verificados y puntuación de desarrollo. La diferencia de información impide atribuirnos sus resultados. |

## Decisiones de ingeniería

[FreeHand](https://github.com/microsoft/FreeHand) entrega shell, memoria y medidor al modelo. Los autores advierten que la estructura adicional aún ayuda a modelos débiles. En DSH se puede reducir el contexto y dejar que el modelo seleccione acciones autorizadas. El orquestador conserva presupuesto, aislamiento, auditoría y decisión de promoción. No habilitar shell irrestricto para imitar la interfaz. El presupuesto aplicado por el host y un medidor visible en cada turno son mecanismos distintos. Este ensayo no evalúa el segundo.

[Codex CLI](https://github.com/openai/codex) y [Claude Code](https://github.com/anthropics/claude-code) sirven como referencias de interacción local y trabajo con repositorios. [OpenHands](https://github.com/OpenHands/OpenHands) documenta ejecución opcional aislada. Se revisaron interfaces públicas, sin inferir algoritmos privados. DSH mantiene la ejecución de herramientas y Alaira decide admisión, evaluación y reversión. Conservar estos límites evita que el agente que propone una edición pueda declararla ganadora.

## Ensayo pareado de memoria

Desde la raíz compilada, ejecutar los dos comandos de [Candidate history](../../../alaira-core/README.md#candidate-history). Cada brazo crea raíces nuevas. Se mantienen catálogo reducido de desarrollo, semilla, temperatura, perfil mínimo, dos rondas y un candidato por ronda. Solo cambia la opción de historial. El proponente simulado cambia el texto únicamente al reconocer su edición previa con puntuación cero.

| Historial | Ediciones distintas | Ejecuciones auditadas | Aciertos | Promociones |
| --- | ---: | ---: | ---: | ---: |
| Desactivado | 1/2 | 8/8 | 0/8 | 0/2 |
| Activado | 2/2 | 8/8 | 0/8 | 0/2 |

Las 16 ejecuciones incluyen bases y candidatos repetidos. Son dos campañas simuladas, sin muestras independientes de capacidad. Se probó que la memoria cambia la segunda propuesta y que el sistema rechaza cambios sin ganancia. Ningún dato reservado original participó. No hay evidencia de aprendizaje del proponente ni de ventaja de rendimiento. Para medirla se necesita el ensayo de padres comunes descrito en Evolución.

## Contexto mínimo

En el mismo entorno compilado se ejecutó `node --experimental-transform-types --no-warnings alaira/eficiencia/testing/minimal-profile-check.mts`. En tres tareas de desarrollo de agent-v1-hard las solicitudes sumaron 403172 bytes con la configuración predeterminada y 85868 con la mínima. La proyección de estas últimas sumó 64940, un 24,4% menos respecto a la mínima. El ensayo comprueba las huellas de herramientas y opciones, el contenido de usuario salvo catálogo y los resultados de herramientas. La proyección se calcula sobre solicitudes capturadas. Es una estimación de tráfico, sin medición de tokens facturados o aciertos de un modelo real.
