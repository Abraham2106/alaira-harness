# Checkpoint 19 — métricas nativas y límites de captura

## Build integrado anterior

Handle88418 terminó exit0: build:artifacts7/7 en252.99s,327artefactos; build:check2/2 en175.29s. Logs foundation-final-artifacts.log/foundation-final-check.log. Esta comprobación precede al incremento de métricas nativas/capacidades descrito abajo; no atribuirle esa cobertura posterior.

## Implementación

LlamaCppAdapter acepta callback opcional de timings nativos y observa campos predicted_n/predicted_ms/prompt_ms del stream autenticado llama.cpp, documentados en https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md#post-v1chatcompletions . No modifica request/agent-loop. OpenAI dialect LM Studio no recibe esta interpretación. Valida conteo/tiempos y calcula tokens/s de decodificación por intervalo nativo. Ausencia permanece unknown; tiempo0 no genera tasa. LocalMetrics los conserva solo para petición activa coincidente, excluyendo auxiliares. UI los separa de tasa efectiva y TTFT observado.

/profiles informa provider/model y captureSupported para motores con captura validada implementada. Panel deshabilita guardar en otros motores con motivo, mantiene restore/import/export y verifica identidad del recurso para evitar capacidades cruzadas al cambiar modelo. Endpoint save sigue imponiendo requisitos; el botón no sustituye al backend.

Tipos host/UI exit0. Bundles de métricas previos al pequeño incremento captureSupported pasaron (host273.35kB/UI364.58kB). Después, tipos host/UI de ambos incrementos pasaron. Revisión visual no realizada: Work mantiene navegador deshabilitado. No repetir escáner externo rechazado.

## Medición real

Native-timing-2026-11-02.json: Nemotron gemma4, llama.cpp b11870, RTX2050, contexto65536/Q8 respaldado por registro validado cuyo fingerprint coincide con request execution. Carga completa52.165s. Respuesta de3tokens: tiempo nativo de decodificación202.253ms →14.8329tokens/s; prompt nativo92338.203ms. Tasa efectiva0.03223tokens/s porque incluye preparación/prompt/cola. No comparar esta muestra de tres tokens como benchmark estable ni atribuir cifras de contexto16384 a este contexto65536.

VRAM710→3266→710MiB, final unloaded. No nuevas descargas. Se cerró instancia aislada72442 después. No inferir RAM exclusiva de modelo ni TTFT nativo de prompt_ms.

## Entrega en curso

Compilación integrada posterior a TODOS estos cambios iniciada con handle55685: artifacts seguido de check; logs foundation-delivery-artifacts.log/foundation-delivery-check.log. Recuperar antes de repetir. El objetivo completo aún no está acreditado; consultar auditoría y límites de backends.
