# Checkpoint 11 — ajustes Ollama por manifiesto

Implementado: variante declarativa `ollama-manifest`, SHA identifica manifiesto nativo y no pesos GGUF. Solo motor Ollama; rechaza fuentes GGUF, load defaults y thinking no soportados. Conserva variantes GGUF y perfiles llama.cpp existentes. Activación y useInChat resuelven manifiesto exacto local antes de aplicar defaults de generación vía proveedor PI existente. Save por chat actualiza PI sin cambiar selección global; fallo al escribir registro restaura parámetros anteriores. Configuración GET informa solicitado separado de contexto nativo y generación aplicada desconocida.

Observación API real, sin cargar modelo: guardó maxTokens1024, temperature0.3, topP0.85; lectura devolvió identidad del manifiesto esperado y valores exactos. Cambiar contexto respondió400. Inventario nativo /api/ps vacío después. Evidencia Base-local-ollama-configuration-2026-11-02.json. Instancia y registro independientes de sesión principal; servidor Ollama propio cerrado. No inferencia nueva en esta observación, no acreditar muestreo nativo por la persistencia.

Tipos host y bundle aprobados; bundle262.29kB. Sin suites de tests. Pendiente: UI nativa Ollama, perfiles portables por motor, lectura efectiva de generación cuando motor lo permita, QVAC positivo, Ornith y backend real LM Studio. Objetivo activo; no marcar completo.
