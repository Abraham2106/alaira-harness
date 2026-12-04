# WP-03 — Cancelación y tool call de Ollama

Medición: 2026-11-01, 02:30–02:32 hora local. Harness PID 20780. Ollama PID 24592, padre 20780. No se descargaron pesos y no se detuvo un Ollama ajeno.

## Carga

`alaira-nemotron-e4b-q4:latest` quedó `ready`. `/api/ps`: contexto 16384, `size_vram` 2.245.043.158. VRAM 2.800 MiB.

## Cancelación

`session/prompt` con «Cuenta del uno al cuarenta, un número por línea.» `session/cancel` a los 44 ms: HTTP 200, `accepted: true`. `turn/end`: `kind: aborted`, `reason.kind: user`. No llegó una frase del modelo; la cancelación entró antes. Tras cancelar, el modelo seguía en `/api/ps` y la VRAM seguía en 2.800 MiB.

## Tool call

Segundo turno: «Lee el archivo .runtime/alaira-smoke-pid.txt con una herramienta de lectura y cita solo el número que contiene.»

- `tool/call` `read`, `call_y00sw0cd`, argumento `file_path` `.runtime/alaira-smoke-pid.txt`
- `tool/result` devolvió el archivo, cuyo contenido es el PID 20780
- `turn/end` `kind: completed`

## Unload

HTTP 200, `unloaded`. VRAM de vuelta a 506 MiB.

## Sigue fuera de 3.1

Versión visible en el objeto del motor, instalación oficial bajo pedido, versión incompatible y puerto ocupado por un proceso ajeno.
