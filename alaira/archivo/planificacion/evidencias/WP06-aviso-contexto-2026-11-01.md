# WP06 — aviso de contexto en la biblioteca

Fecha: 2026-11-01, 04:34. Navegador del IDE, biblioteca local.

`stories260K-f32.gguf` figura como «probablemente cabe», contexto 2048, caché KV 1.310.720 bytes, margen 512 MiB, RTX 2050. El motivo incluye: «This model context is below the deployment target for Harness instructions and tools.» También avisa que no hay plantilla de chat embebida. La etiqueta sigue diciendo que es una estimación de memoria y no una medición de velocidad.

`stories260K-infill-F32.gguf` queda «desconocido»: «This model declares too little context for the local chat bridge». `QVAC assessModelFit` queda `unknown`.
