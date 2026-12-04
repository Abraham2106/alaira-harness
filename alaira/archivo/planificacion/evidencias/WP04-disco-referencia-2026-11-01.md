# WP04 — disco insuficiente y archivo con otra referencia

Fecha: 2026-11-01, 04:19. Registro temporal, no la biblioteca viva.

Dos filas apuntaban al mismo `stories.gguf` de 1.185.376 bytes. `remove` con borrado respondió `File has other library references`. Siguieron las dos filas y el archivo no cambió de tamaño ni de fecha.

Una transferencia declarada de 200 GiB respondió `Insufficient disk space for the model and download safety margin` antes de llamar a la red. El estado quedó en `queued` y no se creó un `.part`.

La caché de catálogo escribió una ficha viva con `cached: false`. Al fallar la recarga devolvió la misma ficha con `cached: true` y `offlineError: catalogue unreachable`. Sin archivo previo, ese fallo se propagó.
