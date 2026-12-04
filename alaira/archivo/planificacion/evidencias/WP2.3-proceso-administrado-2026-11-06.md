# WP2.3 — Processus llama.cpp administrado, 2026-11-06

Estado: incremento parcial; WP2.3/G2 abiertas. Continúa la corrección `effeafac69`.

## Implementación

- `LlamaCppLifecycle` recibe el servicio `subprocess` montado. El plugin lo declara como dependencia y lo pasa a los slots existentes; no crea otro gestor de procesos ni cambia la cola.
- El servidor se inicia con argv explícito, stdin ignorado, stdout/stderr piped y grace de 1000 ms. Conserva selección de dispositivo, modo offline, API key aleatoria en entorno y puertos loopback.
- `Unload` llama `terminate()` y espera `waitForExit()` del mismo handle, con observación acotada a 5000 ms. Falso, excepción o terminación fallida retienen propiedad y permiten reintento. La salida directa deja de equivaler a rango libre.
- El estado diferencia hijo terminado de rango pendiente: conserva `ownedProcess: true` y muestra error hasta confirmación. No publica readiness si el proceso salió durante la consulta.
- El entorno declara tombstones para credenciales/HF/LLAMA ambientales, evitando que la fusión del provider vuelva a introducir valores filtrados. Solo se autoriza la API key generada para este servidor.
- Dependencia workspace existente enlazada offline con scripts desactivados; cero descargas. El primer intento sandbox falló por EPERM de symlink; la ejecución autorizada terminó correctamente.

## Verificación

- 21/21 casos focalizados de `llama-engine.spec.ts` y `model-factory.spec.ts` aprobados. Incluyen lanzamiento delegado sintético, secreto ambiental excluido, key propia, ausencia de confirmación de rango, timeout/error y reintento. No son pruebas de inferencia ni de un Job Object real.
- Bundle local-models generado y comando EXIT=0, 287,61 kB.
- Tipos host finales EXIT=0; lint staged, diff-check y hooks normales aprobados. Commit `6ffb1504a5`, sin push; worktree limpio.
- Composición web oficial con home temporal, modelo sintético, telemetría apagada y puerto aislado: EXIT=0; cuatro drivers cold publicados, auth fence 401, read permitido, herramienta no autorizada denegada y auditoría preservada. Proceso cerrado y home eliminado. Evidencia `Ola2-proceso-administrado-web-2026-11-06.json`.

## Límites

La fuerza de la confirmación depende del provider montado: subprocess-local documenta Windows Job cuando está disponible y fallback más débil en caso contrario. Se comprobaron aquí dos escenarios nativos de fixture (abajo), sin equipararlos a la ejecución de llama.cpp real ni a una medición de GPU. Las composiciones de motores locales requieren provider de procesos host-local. No hay aún reserva GPU durable, CAS/epoch, fencing entre instancias o recuperación, ni prueba nueva de VRAM; Ollama/LM Studio conservan sus respectivos ciclos de vida.

El Harness del usuario en 3080 no se reinició. La composición de verificación usa otro home/puerto y modelo sintético.

## Reversión

Revertir este incremento (lifecycle, wiring, dependencia y pruebas), manteniendo la corrección previa de propiedad `effeafac69`. Sin cambios a formatos publicados de sesión, pesos o telemetría.

## Prueba nativa del provider en este equipo

- Runner compilado: Vitest e2e, filtro built ./runner, 1 aprobado y 1 omitido. En Windows el caso llama directamente launchWindowsJob y bindManagedProcess; ejecuta Node, espera done y waitForExit, y verifica salida/cwd/entorno. No usa fallback en ese caso.
- Dispose real: process-exit.spec.ts, filtro normal terminate-and-join disposal, 1 aprobado y 4 omitidos. El fixture monta el provider local, lanza un árbol propio y la prueba espera que líder y descendiente ya no existan antes de aprobar; confirma retiro del listener propio y conservación del ajeno. EXIT=0.
- Estas pruebas acreditan los fixtures descritos en Windows. Falta todavía comprobar llama.cpp real con modelo y VRAM bajo el futuro ownership durable; no se atribuye esa evidencia a los fixtures.
