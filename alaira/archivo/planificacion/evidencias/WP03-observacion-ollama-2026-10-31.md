# WP-03 observación 3.1 — propiedad del proceso Ollama

Fecha de medición: 2026-10-31, 23:47 hora local (UTC−6). Observación en el perfil ya abierto. No edita código, `TASK-PLAN.md` ni el canvas. No trata `planificacion/evidencias/Ollama-real-2026-10-25.json` como esta prueba.

## Señal de reinicio y servidor usado

La espera de `${ALAIRA_ROOT}\.runtime\alaira-restart-ready.txt` empezó a las 23:38:38 y cumplió 4 minutos sin que el archivo existiera (`READY_TIMEOUT`). Una comprobación inmediata después del plazo también lo encontró ausente.

El archivo apareció después, a las 23:43:37 (119 bytes). Al tomar el candado, a las 23:47:04, ya estaba. Su URL de origen es `http://127.0.0.1:3080`. Ese es el mismo listener que ya respondía: PID **18384**, `node.exe`, inicio 23:40:42, comando `apps\cli\src\bin.ts web --patch ..\.runtime\alaira-smoke.patch.yml --host 127.0.0.1 --port 3080 --no-open`. El proceso 18384 seguía vivo al cerrar esta sonda. No se detuvo.

Autenticación medida en ese proceso: `GET /?token=…` respondió **303** y entregó la cookie de sesión. El cliente web usa esa cookie (`credentials: 'same-origin'` en `local-models-api.ts`); esta sonda envió el mismo `Cookie`. `GET /api/alaira/local-models` respondió **200**. No hubo 401.

`llamaDevice` no se modificó. El patch de este perfil sigue en `NVIDIA GeForce RTX 2050` en `.runtime/alaira-smoke.patch.yml`.

## Hechos del snapshot y del puerto 11434

`GET /api/alaira/local-models`, motor `id: ollama`, 2026-10-31T23:47:04.6485740−06:00:

| Campo | Valor medido |
| --- | --- |
| `available` | `false` |
| `installed` | `true` |
| `ownedProcess` | `false` |
| `processId` | `null` |
| `version` | `null` |
| `error` | `fetch failed` |
| `models` | lista vacía (`modelCount` 0) |
| `installMethod` | `winget` |
| `installation.status` | `idle` |

`installMethod: winget` es el valor que `OllamaLifecycle.status()` escribe en Windows. Esta sonda no ejecutó `winget`. El estado de instalación estaba en `idle`.

Puerto `127.0.0.1:11434`, en el mismo minuto:

- `GET /api/version`, `GET /api/ps` y `GET /api/tags` no obtuvieron respuesta HTTP. `curl` salió con error 7: `Could not connect to server` (unos 2 s cada uno).
- `Get-NetTCPConnection` no mostró ningún listener en 11434.
- No había ningún proceso de nombre `ollama`.

No hay PID de Ollama, propio ni ajeno, en esta medición. El `processId` del snapshot es `null`, coherente con `ownedProcess: false`.

El binario portable `\.runtime\alaira-smoke-home\alaira\engines\ollama\ollama.exe --version` imprimió `Warning: could not connect to a running Ollama instance` y `Warning: client version is 0.40.11`. Después de ese comando seguía sin haber listener en 11434. Esa cifra es la versión del cliente en disco. El snapshot del panel no la mostró: el campo `version` llegó `null` porque el servidor no respondió y la ruta tampoco rellena versión desde el ejecutable.

En disco, bajo el `modelsRoot` de ese home, existe el manifiesto `models\ollama\manifests-v2\ollama.com\library\alaira-nemotron-e4b-q4\latest`. El catálogo vivo no lo listó: `/api/tags` no llegó a ejecutarse contra un servidor.

## Rama ejecutada

Condición medida: `ownedProcess` es falso y 11434 no responde. La rama de Load para capturar el error «Ollama is running outside Alaira…» exige que el puerto responda. La rama de Load, streaming, Unload y VRAM exige `ownedProcess` verdadero. Ninguna de las dos se cumplió.

No se envió `POST /api/alaira/local-models/activate`, ni `POST /chat/load`, ni `POST /chat/use`. Un Load con el puerto cerrado habría entrado en `OllamaLifecycle.start()` y habría engendrado un `ollama serve`. Eso queda fuera de las dos ramas.

No se envió `POST /engine/stop`. No se descargaron pesos. No se midió VRAM con `nvidia-smi`, porque esa serie pertenece a la rama de proceso propio.

## Criterio 3.1

Cubierto en esta ejecución:

- Detección de un ejecutable ya presente con el puerto cerrado: `installed: true`, `installation.status: idle`, sin instalar.
- El snapshot distingue la ausencia de un hijo propio: `ownedProcess: false` y `processId: null`, y el sistema no tenía un proceso Ollama.
- El servidor de Harness en 3080 (PID 18384) no fue detenido.
- No se actuó sobre un servicio ajeno: no había listener en 11434 y no se llamó a parar ni a matar.

Queda abierto:

- Instancia ajena viva. Falta un PID que escuche en 11434, el Load que debe devolver el error de `ollama-chat-runtime.ts` cuando la GPU fijada no es `auto`, y la comprobación de que ese PID sigue vivo después. Aquí no había a quién conservar.
- Load persistente desde Harness, respuesta corta en streaming, Unload hasta ausencia en `/api/ps`, y VRAM antes, durante y después.
- Versión visible en el snapshot o en el panel. El `0.40.11` de arriba es solo el cliente en disco.
- Catálogo real por `/api/tags`. La lista del snapshot está vacía porque el fetch falló.
- `OLLAMA_NO_CLOUD=1` en un proceso engendrado por Alaira. No se engendró ninguno.
- Streaming, cancelación y una tool call ejecutada por Harness.
- Windows sin Ollama, instalación existente antes de instalar, puerto ocupado como conflicto de arranque, versión incompatible e instalación cancelable.

`Ollama-real-2026-10-25.json` sigue siendo la inferencia nativa anterior. No cubre este recorrido.
