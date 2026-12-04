# 3.2 — Arreglo del handshake IPC de QVAC en CPU

Fecha: 2026-11-01. No se reinició el servidor del puerto 3080 (PID 18384). No se cambió `qvacDevice`. No se descargaron pesos. No se hizo Load del GGUF.

## Causa

El worker Bare lo arranca `@qvac/sdk` en `dist/src/client/rpc/node-rpc-client.js`, no el adaptador. El spawn usaba `stdio: ['inherit', 'inherit', 'pipe']`.

El arreglo anterior de este repo le da al proceso de Alaira un stdin heredado válido cuando no hay consola: `Start-Alaira-Smoke.ps1` y el arranque del PID 18384 redirigen la entrada a `.runtime/alaira-smoke-stdin.txt`. Ese archivo vacío llega a Node, y Bare lo hereda. En Windows ese handle es un archivo (o queda atado al puerto de completion de Node). Bare arranca y se queda vivo, pero no marca el IPC. No hay código de salida ni texto en stderr. El temporizador interno del SDK corta a los 30000 ms, que es `DEFAULT_RPC_INIT_TIMEOUT_MS`, no `qvacProbeTimeoutMs` (60000 en el overlay). El texto medido el 2026-10-31 sale de ahí:

`RPC initialization timed out after 30000ms — the worker process may have failed to start`

`Worker did not establish IPC before the RPC initialization timeout`

Subir el plazo de la sonda no completa el handshake: el proceso no avanza. El dispositivo de la carga sigue siendo `cpu`; este corte ocurre antes de `loadModel` y de `getLoadedModelInfo`.

## Arreglo

En el mismo spawn, stdin pasa a ser una tubería y el extremo de escritura se deja abierto. stdout sigue en `inherit` y stderr en `pipe`. La tubería es un stdin vivo que el worker hereda; EOF no lo apaga. No se tocó `qvac-adapter.ts`: no lanza el proceso. Siguen el dispositivo `cpu`, el plazo configurable de la sonda y la negativa a fingir GPU.

## Comprobación, sin Load

Misma forma de arranque que el servidor: Node 24.22.1, ventana oculta, stdin redirigido a un archivo vacío, sin consola. El script solo llama `getSystemResources()` y `close()`. No llama `loadModel`.

Antes del cambio, con `QVAC_RPC_INIT_TIMEOUT_MS=20000`:

`FAIL` a los 20032 ms, el mismo mensaje y la misma causa de IPC.

Después del cambio, con `QVAC_RPC_INIT_TIMEOUT_MS=25000`:

`PASS` a los 14141 ms, claves `capabilities`. El padre seguía con stdin de archivo (`fd` 0, no TTY).

```powershell
$root = '${ALAIRA_ROOT}'
$node = Join-Path $root '.runtime\node-v24.22.1-win-x64\node.exe'
$env:QVAC_SDK_PATH = Join-Path $root '.runtime\qvac\node_modules\@qvac\sdk'
$env:QVAC_RPC_INIT_TIMEOUT_MS = '25000'
Start-Process -FilePath $node -ArgumentList "`"$root\.runtime\qvac-handshake-probe.mjs`"" -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardInput "$root\.runtime\qvac-handshake-stdin.txt" -RedirectStandardOutput "$root\.runtime\qvac-handshake-stdout.log" -RedirectStandardError "$root\.runtime\qvac-handshake-stderr.log" -PassThru
```

El script importó `@qvac/sdk` desde `QVAC_SDK_PATH` y midió `getSystemResources()`.

Tipos y spec, desde `deepseek-harness`, con ese mismo `node.exe`:

```text
node node_modules/typescript/bin/tsc -p packages/host/local-models/tsconfig.json --noEmit
node node_modules/vitest/vitest.mjs run packages/host/local-models/tests/qvac-adapter.spec.ts
```

`tsc` salió 0. Vitest: 6/6.

## Qué no queda demostrado

El PID 18384 cargó el spawn viejo al arrancar. Este proceso no recarga `node-rpc-client.js` hasta un reinicio. Ese reinicio no se hizo: el puerto 3080 sigue en la medición de Ollama. Un Load de `stories260K-f32.gguf` contra este servidor seguiría el código anterior. El handshake de arriba es otro proceso.
