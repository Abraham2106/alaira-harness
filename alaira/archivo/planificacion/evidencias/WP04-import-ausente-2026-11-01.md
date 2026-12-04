# WP04 — importación de un GGUF que no existe

Fecha: 2026-11-01. Interfaz viva en `http://127.0.0.1:3080/`, ajustes → Local models → Library.

Ruta enviada por Add file:

`${ALAIRA_ROOT}\.runtime\no-existe-alaira.gguf`

Alerta visible:

`ENOENT: no such file or directory, realpath '…\.runtime\no-existe-alaira.gguf'`

El nombre no apareció como modelo completado. stories260K-f32.gguf siguió listado. Downloads siguió en 3. No se pulsó Add and use, Remove, Load ni Stop.

El promedio de la biblioteca se queda en 96%: un ENOENT no cubre migración entre discos ni una unidad extraíble.
