# Corrección — procedencia del contexto reportado

Al revisar WP1.1 se encontró que `LlamaCppLifecycle.effectiveContext` se asignaba desde el perfil enviado al proceso. `status()` leía el estado de reposo desde `/props`, pero no leía el contexto aplicado. La fábrica copiaba ese valor configurado al perfil activo. Por tanto, el nombre “efectivo” no estaba acreditado por readback.

Esta corrección se aplica a los campos de contexto en `G0-native-2026-11-03.json` (32768) y `W1-driver-native-2026-11-03.json` (65536): son valores de perfil configurado. Se conservan esos archivos para no alterar evidencia histórica. Sus pruebas de carga/respuesta/descarga, VRAM y tiempos son reales; no validan por sí solas una ventana aplicada de esos tamaños ni una respuesta con8192tokens de salida.

Corrección de código: leer y validar `default_generation_settings.n_ctx` junto a `is_sleeping` desde el endpoint autenticado `/props`, usado tanto al consultar estado como al reutilizar el proceso. Si falta o contradice límites, el estado pasa a error y la fábrica no publica éxito. `contextWindowSource` distingue native/configured/unavailable. El smoke actualizado exige procedencia native y coincidencia con el perfil aplicado.

Fuente primaria del campo: [llama.cpp server README](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md), sección GET /props; corroborado con [server-context.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/server-context.cpp), que publica `meta.slot_n_ctx`. El modelo de entrenamiento y los flags solicitados no son sustitutos de esta lectura.

Validación nueva pasada y proceso terminado con exit0: `W1-native-context-readback-2026-11-03.json`. Contexto65536 confirmado desde `/props`, límite de salida configurado8192, carga38735ms y VRAM351→3169→351MiB en RTX2050. Respuesta no vacía, Unload y cierre limpio comprobados; lock liberado. No es una prueba de generar8192tokens ni de llenar toda la ventana. Tipos/bundle locales y31casos de parser/fábrica/chats pasaron. G1 sigue abierta; esta evidencia acredita únicamente el recorrido nativo actualizado.
