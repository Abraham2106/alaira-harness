# Inventario de esta máquina — 1 nov 2026, 03:13

`nvidia-smi` lista una sola GPU: NVIDIA GeForce RTX 2050, 4096 MiB, UUID `GPU-7887721f-efad-b4ed-7be4-26a306dd59f7`.

WMI también ve `AMD Radeon(TM) Graphics` con `AdapterRAM` 536.870.912. Ese valor no entra en el inventario de Alaira.

`GET /api/alaira/local-models` en el proceso 27864 devolvió:

- CPU: AMD Ryzen 5 7535HS with Radeon Graphics
- RAM: 6.442.221.568 libres de 16.329.850.880
- `gpuDetection`: `nvidia-smi`
- una GPU: NVIDIA GeForce RTX 2050, 4.294.967.296 bytes
- disco libre de la raíz de modelos: 47.258.075.136 bytes

En el navegador, Ajustes → Modelos locales → Motores → This computer muestra la misma separación: el Ryzen, «6.1 GiB / 15.2 GiB» y «NVIDIA GeForce RTX 2050 · 4.0 GiB». La Radeon no aparece como VRAM.

Sigue sin medirse un equipo solo CPU, un detector que falle y una memoria que cambie entre dos evaluaciones.

## Turno con stories260K, no cuenta como respuesta

El modelo de 1,1 MiB cargó (el control pasó a Unload) y se descargó después. En la sesión de matemáticas y en una sesión nueva, el turno «di hola» terminó en Failed: `request (8367 tokens) exceeds the available context size (2048 tokens)`. El texto anterior de la sesión de matemáticas sigue visible. No hubo frase del modelo.
