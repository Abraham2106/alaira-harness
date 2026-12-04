# Herramientas sin confirmar y dispositivo Vulkan1 — 2026-11-01 12:41

La tarjeta de llama.cpp dice Model unloaded, 4 models, b11870, NVIDIA GeForce RTX 2050. El estado del motor, con el modelo en Load, trae `device: Vulkan1`, `backend: auto` y `deviceName: NVIDIA GeForce RTX 2050`. La tarjeta no muestra el id Vulkan1. El contexto 65536 sigue sin una medición nativa de llenado. 3.4 pasa de 90% a 92%.

En la ficha `ggml-org/test-model-stories260K-infill`, Source & compatibility dice: «Tool calling support: unknown until the engine inspects the installed model.» La licencia es Unknown, la revisión `8857f66c89ad5ee679cc52fd53ddeec7e12ca24b`, el publicador ggml-org y el anfitrión huggingface. El botón dice Use in chat y no se pulsó. Downloads siguió en 3. No hubo una tool call de QVAC. 3.2 pasa de 86% a 88%.

Motores, 98×0,30 + 88×0,30 + 92×0,20 + 92×0,20, pasa de 92% a 93%. El ponderado pasa de 89,6% a 89,8%.

QVAC seguía Available, 4 models. No se pulsó Stop. El selector sigue en el Nemotron, con Load y Full access.
