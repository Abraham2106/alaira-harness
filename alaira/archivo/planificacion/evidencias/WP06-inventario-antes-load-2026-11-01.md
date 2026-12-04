# Inventario antes de Load — 2026-11-01 14:19

Con el selector en stories260K-f32.gguf (ya en disco, 1.185.376 bytes) y el motor en unloaded, Load pasó a Unload en 3,8 s. Downloads siguió en 3.

El perfil de ejecución, con el modelo listo, mostró RAM total 16.329.850.880 bytes, VRAM 4.294.967.296 bytes (RTX 2050), contexto 2.048, salida máxima 512 y KV 1.310.720 bytes. Esos datos salen del inventario que `ModelProfileFactory.create` pide antes de que `ProfiledLlamaRuntime.startModel` arranque el proceso nativo.

La RAM disponible del panel pasó de 2.790.313.984 a 2.546.704.384 bytes con el modelo residente. Unload devolvió el botón a Load. No se envió un mensaje.

6.1 pasa de 86% a 88%. El ajuste, (88+98)/2, pasa de 92% a 93%. El ponderado pasa de 90,1% a 90,2%.

La sesión Hola quedó con stories260K en Load y Full access. El predeterminado del agente sigue apuntando al Nemotron; no se volvió a cargar el Nemotron.
