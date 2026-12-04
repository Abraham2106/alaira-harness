# Filtro de motor y Ollama sin nube — 2026-11-01 14:23

## Marketplace (5.2)

En la ficha `ggml-org/test-model-stories260K`, Target engine ofrece Any engine, llama.cpp, Ollama y QVAC. Con cada valor quedó 1 fila: stories260K-f32.gguf. Downloads siguió en 3.

La ayuda Quantization & fit dice que Use in chat prepara llama.cpp para un GGUF descargado, que QVAC y Ollama siguen opcionales, y que el soporte de formato no fija arquitectura ni compatibilidad de herramientas. El botón Use in chat estaba visible y no se pulsó.

5.2 pasa de 96% a 98%. El marketplace, (99+98+92)/3, sigue en 96%.

## Entrega (8.1)

El listener en 11434 es `...\\alaira-smoke-home\\alaira\\engines\\ollama\\ollama.exe serve`. Su padre es el harness 28740. La API local responde versión 0.40.11. El arranque gestionado en `engines.ts` fija `OLLAMA_NO_CLOUD=1`. No se inspeccionó el bloque de entorno del proceso en vivo. No se pulsó Stop.

8.1 pasa de 76% a 78%. La entrega, (78+74)/2, pasa de 75% a 76%. El ponderado pasa de 90,2% a 90,3%.

La sesión Hola sigue con stories260K-f32.gguf, Load y Full access.
