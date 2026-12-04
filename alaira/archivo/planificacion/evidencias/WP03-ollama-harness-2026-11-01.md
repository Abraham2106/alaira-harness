# WP-03 — Load, respuesta y Unload de Ollama en Harness

Fecha de medición: 2026-11-01, 00:57–01:06 hora local (UTC−6). Servidor ya en marcha, PID 18384, sin reinicio. No se ejecutó `winget`, no se cambió `llamaDevice`, no se descargaron pesos y no se editó código, `TASK-PLAN.md` ni el canvas.

## Puerto antes de engendrar

`127.0.0.1:11434` no aceptaba conexión y `Get-NetTCPConnection` no mostró listener. No había un Ollama ajeno que conservar. `POST /api/alaira/local-models/engine/start` con `{"engine":"ollama"}` respondió HTTP 200 en **12,4 s**: `ownedProcess: true`, `alreadyRunning: false`.

El hijo es PID **26124**, `ollama.exe`, padre **18384** (`node.exe`). Ejecutable:

`.runtime\alaira-smoke-home\alaira\engines\ollama\ollama.exe serve`

`/api/tags` listó `alaira-nemotron-e4b-q4:latest` a los 0,2 s de quedar el servidor listo. El mismo nombre quedó en el snapshot, con `available: true`, `installed: true`, `ownedProcess: true` y `processId: 26124`. `installMethod` sigue diciendo `winget` porque eso es lo que escribe `status()` en Windows; esta pasada no instaló nada.

## Versión

`GET /api/version` del proceso propio devolvió **0.40.11**, la misma cifra del cliente en disco. El objeto `ollama` de `GET /api/alaira/local-models` sigue sin campo `version`.

## Carga

Sesión nueva del perfil: `session-2330d3d8-fd24-4186-a5aa-065bdd8cdcfe`.

| Paso | HTTP | Duración | Estado |
| --- | --- | --- | --- |
| `POST /chat/use` con `engine: ollama` y `alaira-nemotron-e4b-q4:latest` | 200 | 21,5 s | `ready`, `canSend: true` |
| `POST /chat/load` sobre la misma sesión | 200 | 70 ms | `ready`, `canSend: true` |

`/api/ps` en ese momento:

- `name`: `alaira-nemotron-e4b-q4:latest`
- familia `gemma4`, `parameter_size` `7.5B`, `Q4_K_M`
- `context_length`: **16384**
- `size_vram`: 2 245 043 158 bytes (2141 MiB)
- `size`: 7 130 411 170 bytes
- runner `llama-server.exe` del mismo árbol portable

El manifiesto en disco del GGUF pesa 6 180 446 208 bytes. El contexto efectivo de esta residencia es el de `ollamaContextWindow` (16384), no 65536.

## VRAM de la RTX 2050 (4096 MiB)

| Momento | Usada | Libre | Utilización |
| --- | --- | --- | --- |
| Comprobación inicial, puerto cerrado | 762 MiB | 3201 MiB | 37 % |
| Justo antes de `engine/start` | 799 MiB | 3164 MiB | 17 % |
| Servidor vivo, modelo aún fuera de `/api/ps` | 799 MiB | 3164 MiB | 6 % |
| Modelo residente, justo después del Load | 3093 MiB | 870 MiB | 3 % |
| Pico de la serie durante la residencia | 3106 MiB | 857 MiB | 41 % |
| Después de salir de `/api/ps` | 799 MiB | 3164 MiB | 49 % |
| Cierre de la sonda, `/api/ps` vacío | 883 MiB | 3080 MiB | — |

El salto de residencia es de unos 2300 MiB sobre la línea de 799 MiB, coherente con `size_vram`. En el pico apareció `llama-server.exe` de `engines\ollama\lib\ollama\`.

## Respuesta

Se envió `session/prompt` con el texto `di hola` por el recorrido de chat (`session/follow` y proveedor `alaira-ollama`). El RPC respondió OK. `request/context` anotó `contextWindow: 16384`.

No llegó texto del modelo. El turno cerró a los **29,3 s** con error. El primer intento de generación devolvió HTTP 500 del runner:

`llama-server process has terminated: exit status 0xc0000409 … CUDA error: shared object initialization failed`

El reintento de Harness, menos de medio segundo después, terminó en:

`The selected model is not loaded. Press Load before sending a message.`

El Visor de eventos de Windows registró `llama-server.exe` contra `ucrtbase.dll`, código `0xc0000409`, a las 00:58:44. En ese intervalo `/api/ps` quedó vacío y la VRAM volvió a 799 MiB.

Dos cargas posteriores (`POST /chat/load`, 27,1 s y 27,0 s) repitieron el mismo cierre del runner. La tercera llegó a unos 3095 MiB y soltó la memoria sin dejar el modelo en `/api/ps`. No se envió otro prompt después de esas cargas fallidas. No hay una frase del modelo que guardar.

## Unload

`POST /chat/unload` respondió HTTP 200 en **13 ms**, estado `unloaded`, `canSend: false`. `/api/ps` ya no listaba el modelo y siguió vacío al cerrar. El modelo no quedó cargado.

## Proceso que sigue abierto

PID 26124 sigue siendo hijo de 18384 y es quien escucha en 11434. PID 18384 sigue escuchando en 3080. No queda `llama-server.exe`.

Entorno leído del bloque del proceso 26124, solo las variables que pone el arranque:

- `OLLAMA_NO_CLOUD=1`
- `OLLAMA_HOST=127.0.0.1:11434`
- `OLLAMA_MODELS` bajo `.runtime\alaira-smoke-home\models\ollama`
- `CUDA_VISIBLE_DEVICES=GPU-7887721f-efad-b4ed-7be4-26a306dd59f7`
- `OLLAMA_VULKAN=0`
- `ROCR_VISIBLE_DEVICES=-1`
- `GGML_VK_VISIBLE_DEVICES=-1`

## Qué sigue abierto

- Tool call. El turno traía herramientas del perfil y murió antes de invocar ninguna.
- Cancelación. No se envió `session/cancel`; el turno acabó por el fallo del runner.
- Contexto 65536. Esta residencia usó 16384. 65536 sigue siendo la ventana de llama.cpp en el snapshot, y ese motor no se cargó.
