# Privacidad del proceso y ficha sin descarga — 1 nov 2026, 03:25

El proceso 27864, el que escucha en 3080, tiene en su entorno:

- `DSH_TELEMETRY_MODE=DISABLED`
- `DSH_TELEMETRY_DISABLED=1`
- `DSH_TELEMETRY_OTLP_URL` ausente
- `DSH_HOME` en `.runtime/alaira-smoke-home`, no en el directorio de datos real

El parche de esa casa desactiva `session-telemetry-otel`, `otel`, `desktop-product-telemetry` y `product-analytics`. `session-log-deepseek` queda con `enabled: false`.

En Ajustes → General, el interruptor «Upload Session Log when using the official model API» tiene `aria-checked=false`. No se pulsó.

La búsqueda `ggml-org/test-model-stories260K` respondió 200 desde `huggingface`, `online: true`, `ranking: null`, 2 repos, autor `ggml-org`. El JSON no contiene el texto del turno «Hello! How can I help».

En el navegador, Marketplace muestra: «Only the search is sent; hardware stays on this computer» y que descargas y likes no son calidad. La ficha de `stories260K-f32.gguf` dice 1.1 MiB, F32 y «sin evaluación disponible». La cola siguió en Descargas 3. No se pulsó descargar.

Siguen fuera la instalación limpia, el modo sin red, el disco lleno y una captura del paquete HTTP.
