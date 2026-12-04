# Checkpoint 21 — tiempo de carga LM Studio y navegador recuperado

## Cambio implementado

`LMStudioEngine.state()` devuelve el tiempo de su operación SDK Load y confirmación únicamente después de verificar que la misma instancia propia sigue cargada. Se vuelve a comprobar la identidad tras `getModelInfo`, evitando publicar una observación superada por Unload. `/chat/metrics` consulta ese estado para `alaira-lmstudio`, y rotula su alcance `lmstudio-sdk-load-and-confirmation`. No es una medición nativa interna ni velocidad de decodificación. La consulta fría retorna sin importar/conectar el SDK ni cargar modelos; ausencia o error no inventan tiempo cero.

El README documenta el alcance, las exclusiones de registros del checkpoint20 y corrige una descripción antigua de QVAC: un Load explícito sí conserva su handle; una carga temporal de petición se libera al terminar. No se modificó el lifecycle QVAC.

## Verificación realizada

- Tipos del paquete host/local-models: exit0.
- Bundle tsdown del paquete: exit0; 273,89kB.
- Observación directa de la clase real desconectada mediante Node24 + tsx: `state=unloaded`, `hasLoadMeasurement=false`, `connected=false`, `downloadedModels=0`; exit0. No backend simulado ni certificación de carga positiva.
- El primer intento directo con strip-only de Node no pudo interpretar parameter properties de TypeScript; no llegó a ejecutar el motor. Se usó el transformador tsx ya instalado.

La compilación global aprobada del checkpoint20 precede a este pequeño cambio de código. Los tipos y bundle locales acreditan el incremento, no una nueva compilación global de todos los paquetes. No se ejecutaron suites.

## Estado del entorno para continuar

El navegador de Work vuelve a estar disponible: el bloqueo anterior ya no describe el estado actual. La pestaña original 3080 muestra Settings → Local models con `Failed to fetch` y sin conexión Host; no acredita los paneles conectados.

Se inició una única instancia aislada con Run-Foundation.ps1, sesión exec85348, Node PID5572 y puerto127.0.0.1:3082 confirmado en escucha. Pestaña3 del navegador2 conservada para relevo; muestra el requisito normal de autenticación local. La señal de acceso está en el archivo privado foundation-login.txt de foundation-home; no copiarla a evidencias públicas. Reutilizar esta instancia y su mecanismo normal de acceso para continuar, sin quitar autenticación ni reiniciar por un timeout de observación. No se solicitó Load de ningún modelo. Los logs stdout/stderr están vacíos; esto no contradice la escucha confirmada.

Pendientes: revisión visual conectada, perfiles QVAC/LM con garantías verificables, inferencia/GPU LM Studio con backend existente y compilación integrada al terminar los cambios. Objetivo en progreso.
