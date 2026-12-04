# Checkpoint 8 — streaming y truncamiento visible

Comparación real con Nemotron/Ollama y petición mínima idéntica salvo stream=true: terminó en tool_calls con nombre read y argumentos JSON válidos. Evidencia Ollama-native-stream-tool-diagnostic.json. La petición sin streaming del checkpoint 7 también llamó read. No se ejecutó la herramienta en estas llamadas directas. No atribuir el fallo completo del Harness al streaming nativo por sí solo.

UI: el panel Performance & memory ahora presenta el límite solicitado y una advertencia localizada cuando finishReason=max-tokens. Reutiliza Tag warning y el recurso de métricas existente; no cambia el agent loop ni marca una tarea como exitosa. Lectura y rendering de datos añadidos en checkpoint 7. Tipos UI exit 0; bundle cliente recompilado. Sin suites de tests. Revisión visual pendiente por restricción de navegador registrada anteriormente.

Pendiente: comparar cuerpo completo recibido por Ollama con request/header (2048 confirmado) y respuesta nativa completa. Las peticiones mínimas exitosas no acreditan la trayectoria de read del Harness ni reducen el alcance del objetivo. Perfiles de otros motores, QVAC positivo, Ornith, backend LM Studio real y validación final siguen abiertos.

Modelo diagnóstico descargado y servidor Ollama cerrado mediante controles existentes al finalizar.
