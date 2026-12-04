# WP03 — Contexto configurado con stories cargado

Fecha: 2026-11-01. Sesión Hola.

stories260K-f32.gguf de llama.cpp se cargó. El botón pasó a Unload. Source & compatibility mostró la ruta `.runtime\test-models\stories260K-f32.gguf`, «Configured context: 2,048» y «Maximum output: 512».

El medidor del chat, con ese modelo cargado, siguió en 15% y «~9.8K / 65.5K»: prompt del sistema ~1.5K, herramientas ~7.2K, mensajes ~1.9K. No bajó a 2048.

Se pulsó Unload. El selector volvió al Nemotron, el botón a Load y el acceso a Full access. No se envió un mensaje.

Subir 3.3 de 90% a 92% deja el paquete en 91%: 96×0,30 + 86×0,30 + 92×0,20 + 90×0,20 = 91,0. El ponderado sigue en 86,4%.
