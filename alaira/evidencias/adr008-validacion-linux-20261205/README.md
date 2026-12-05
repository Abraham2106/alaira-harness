# Verificación de hooks-latency

Rama probada: `ba2a5d8a3ec22696c824736911b599a33affe45c`. Cuando corresponde, DSH fijado a `1685b5d97d63ea2df7483a89f1c658867efba1c3` y modelo `stealth/tinsel-alpha`; el ensayo MCP usa el fork de su propia rama. Node 24.22.3, Linux. Sin telemetría ni envío de sesiones.

15/15 pruebas locales Linux: contrato de la guarda con ejecutor controlado y paridad/fallo de subproceso en el ensayo C/Python. No mide el hook confinado real ni Windows. Una llamada a un modelo no valida este cambio.

## Confinamiento real en Linux
[GitHub Actions, ejecución 47491186816](https://github.com/Abraham2106/alaira-harness/actions/runs/47491186816) aprobó la matriz de la guarda optativa sobre Docker local: permitir, denegar, rechazar entrada y salida inválidas, rechazar salida parcial tras fallo, y aplicar el plazo y la limpieza. El [resumen estructurado](linux-confined-ci.json) conserva únicamente la salida pública del ensayo, ligado al commit exacto que ejecutó CI. Linux x64, Node v24.22.3, sin inferencia.

El primer paso permitido tardó cerca de 1.495 ms y el permitido repetido 186 ms en ese runner. El plazo observado fue de unos 8.050 ms. Con una muestra repetida por caso no son estimaciones de rendimiento en producción ni evidencia de sustituir Python por C. El modo sigue siendo optativo; Windows no es objetivo de la guarda Linux.
