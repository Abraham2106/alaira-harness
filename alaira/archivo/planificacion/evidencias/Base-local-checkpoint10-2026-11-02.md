# Checkpoint 10 — muestreo por modelo en proveedor compartido

Se añadió soporte de temperature/topP por entrada models/modelOverrides en llm-pi-ai. Schema y materialización validan límites, guardan defaults en el snapshot inmutable de la petición y admiten temperatura explícita de petición por encima del default. Top-p solo con protocolo resuelto openai-completions (incluido el heredado de catálogo); rutas que no lo soportan fallan explícitamente. No modifica carga/contexto nativos. Tres archivos de código; sin nuevas dependencias ni adaptador Ollama duplicado.

Tipos de paquete aprobados antes del ajuste final a protocolo resuelto; comprobación final y bundle registrados al terminar. Sin suites de tests por instrucción del usuario. Aún no conectado al editor/definiciones nativas Ollama, ni validado por inferencia con override de muestreo: no acreditar esos recorridos por compilar.

El fallo de herramientas de checkpoint9 permanece resuelto. Trabajo siguiente: enlazar configuración nativa Ollama con identidad de manifest distinta de SHA GGUF, guardar/restaurar perfiles por motor y Ornith. No representar manifest como hash de pesos GGUF.

Comprobación final: tipos PI exit 0 y bundle exit 0 (127.26 kB), sin limpieza de salidas. Entrada main index.js regenerada. No nueva validación global ni funcional de sampling en este incremento.
