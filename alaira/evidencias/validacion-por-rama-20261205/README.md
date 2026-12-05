# Verificación de hooks-latency

Rama probada: `ba2a5d8a3ec22696c824736911b599a33affe45c`. Cuando corresponde, DSH fijado a `1685b5d97d63ea2df7483a89f1c658867efba1c3` y modelo `stealth/tinsel-alpha`; el ensayo MCP usa el fork de su propia rama. Node 24.22.3, Linux. Sin telemetría ni envío de sesiones.

15/15 pruebas locales Linux: contrato de la guarda con ejecutor controlado y paridad/fallo de subproceso en el ensayo C/Python. No mide el hook confinado real ni Windows. Una llamada a un modelo no valida este cambio.
