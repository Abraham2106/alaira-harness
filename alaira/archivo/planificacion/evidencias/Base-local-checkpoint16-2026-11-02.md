# Checkpoint 16 — Ornith real en RTX 2050

## Recorrido acreditado

Descarga oficial única completa:5780090816bytes, revisión abdd624b12ebf020b767fff532ff44fe552b28c3, SHA25670c112196e0b7023803c9762752e46d29e612a92c83f995bc3ba1ceb07e8fab6. Biblioteca completó verificación y registró el modelo c98a3545-e81b-4461-8c93-3e8dd54b9280. Evidencia de descarga: Ornith-download-2026-11-02.json; observador70528 terminó exit0.

Carga mediante factory existente y llama.cpp en GPU fijada NVIDIA GeForce RTX2050. Arquitectura qwen35, quantización Q4_K_M, contexto real16384, cache q8_0, salida2048, temperature0.6/topP0.95/thinkingtrue. Fuente y preset oficiales del checkpoint15, contexto de aplicación reducido frente a benchmarks. Plantilla embedded conservada; no nuevo motor ni entrenamiento automático.

La tarea real pidió leer alaira-tool-check.txt. Trayectoria contiene tool/call read y tool/result, y marcador correcto (returnedMarker=true). Petición final finished/stop. Perfil de ejecución guardado y exportado1935bytes, sin coincidencias de rutas/credenciales en comprobación del observador; reimportación conservó identidad. No se restauró el perfil en este recorrido: esa operación general estaba acreditada con Nemotron, no repetir innecesariamente ni atribuirla a Ornith.

Carga completa35.659s, preparación coordinador35.484s, carga nativa18.431s. Última petición tras resultado de herramienta: primer output48.195s, duración63.167s,79tokens y tasa efectiva1.251tokens/s. Son métricas de la última petición, no TTFT del turno completo ni velocidad pura de decodificación. No compararlas con Nemotron como benchmark controlado.

VRAM RTX2050:675→3439→675MiB tras Unload. Estado final unloaded/canSend=false. Pesos5.78GB superan VRAM4GB; no están íntegramente en GPU y el recorrido requiere RAM/CPU compartida. No hay medición de RAM exclusivamente atribuible al modelo; muestra global posterior libre6602352KiB. Evidencia detallada Ornith-inferencia-2026-11-02.json.

## Alcance real por motor

| Modelo/formato | Motor | Estado observado |
| --- | --- | --- |
| Ornith1.5-9B Q4_K_M GGUF oficial | llama.cpp | Descarga/SHA, carga RTX2050, lectura con herramienta, respuesta, métricas, guardar/exportar/reimportar perfil, Unload aprobados |
| Mismo GGUF Ornith | Ollama | Formato declarado por editor; todavía no importado ni inferido en este equipo |
| Mismo GGUF Ornith | QVAC | No declarado por receta ni probado; no anunciar compatibilidad |
| Mismo GGUF Ornith | LM Studio | No probado; falta backend local existente |

La UI mantiene estimaciones de cabida orientativas. Esta evidencia no certifica vision, toda herramienta, todas cuantizaciones ni tareas largas. Objetivo general activo: pendientes QVAC, validaciones negativas/persistencia de perfiles, LM positivo cuando exista backend, revisión visual y build final integrado.
