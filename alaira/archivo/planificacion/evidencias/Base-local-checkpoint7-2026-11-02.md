# Base local — checkpoint 7: integración global y herramientas Ollama

## Comprobaciones globales

`build:artifacts`: exit 0, 7 pasos aprobados, 0 fallos/omitidos, 269.33 s. Incluye addon nativo, compilador host, bundles host/desktop, compilador cliente, bundle cliente y web; 327 artefactos registrados. Log privado `.runtime/foundation-build-artifacts.log`.

`build:check`: host y cliente agregados aprobados, 2 pasos, 0 fallos/omitidos, 86.94 s. Log privado `.runtime/foundation-build-check.log`. No se ejecutaron suites de tests.

## Herramientas Ollama: pendiente, fallo reproducido

Nueva sesión real por Harness con Nemotron existente, contexto nativo 16384 y NVIDIA RTX 2050. Se pidió leer `alaira-tool-check.txt`, archivo inocuo con marcador conocido. Carga 19.781 s; petición 20.023 s, primer razonamiento 13.225 s, salida reportada 67 tokens. Final unloaded y servidor cerrado por observador. JSON: `Base-local-ollama-tools-2026-11-02.json`.

La petición de transporte terminó sin error, pero el criterio funcional no se cumplió: no llamó read ni devolvió el marcador. Inspección del evento assistant/message confirmó solo razonamiento, stopReason length / finish max-tokens. No acreditar tool calling por el campo result observed ni por request.status finished. El modelo declara completion/tools/thinking; su parámetro nativo declarado contiene solo stop <turn|>. La ruta PI configurada anuncia maxTokens 2048. Causa del corte prematuro todavía no establecida; no se modificó a ciegas la plantilla o el límite.

## Pendiente del objetivo

Diagnosticar límite de salida Ollama y probar ejecución efectiva de herramienta; parámetros/perfiles de motores adicionales, QVAC con overrides, Ornith, backend real LM Studio y revisión visual. Compilación global aprobada no equivale a estos criterios funcionales. Objetivo activo.

## Diagnóstico siguiente

El request/header persistido confirma maxTokens=2048 para la petición fallida; no solo el valor del selector. Petición mínima directa a /v1/chat/completions con el mismo modelo, max_tokens=2048 y una herramienta read produjo finish_reason=tool_calls y argumentos JSON válidos para el archivo de comprobación. Evidencia: Ollama-native-tool-diagnostic.json (78 tokens de salida). Esta observación no ejecuta read ni acredita el recorrido completo del Harness; acota el problema a la composición/contexto/ruta de petición frente a la petición mínima. No se atribuye todavía una causa al contexto o plantilla.

Se amplió LocalRequestMetrics con finishReason y requestedMaxTokens, conservando el stream y la semántica status existentes. Así finished puede distinguirse explícitamente de max-tokens sin inferir éxito de una tarea. Tipos host y bundle pasaron después de este cambio (259.01 kB). Los checks globales de arriba corresponden al estado anterior a esta pequeña adición. Lectura nativa completada, modelo descargado y servidor Ollama propio cerrado.
