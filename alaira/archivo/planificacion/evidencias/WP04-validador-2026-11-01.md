# Validador y carpeta sugerida — 1 nov 2026, 03:56

Se usó el `stories260K-f32.gguf` ya en disco, en directorios temporales. No se tocó la cola de la interfaz.

Un parcial de 200.000 bytes se reanudó con un ETag de 64 hex distintos del digest publicado. La respuesta fue 206 desde ese offset. La biblioteca escribió: «The resource validator does not match the published digest. The download restarted from the beginning.» La siguiente petición fue desde el byte 0. El archivo final conserva el SHA-256 `270cba1b…d256d`.

Con el mismo archivo y un SHA-256 falso, la fila quedó en `failed` con «Model integrity verification failed; partial preserved for inspection». El parcial sigue en disco con 1.185.376 bytes y la biblioteca quedó vacía.

En Storage, la carpeta sugerida se lee `${USERPROFILE}\AppData\Local\Alaira\models`. No se pulsó «Use suggested folder» ni Save. La carpeta activa sigue en la casa de prueba. El disco lleno sigue sin medirse.
