# Inventario: detector ausente y RAM renovada — 1 nov 2026, 03:47

En el panel, This computer mostró primero 6,0 GiB / 15,2 GiB y «NVIDIA GeForce RTX 2050 · 4,0 GiB». Tras Refresh, la misma sección mostró 6,1 GiB / 15,2 GiB y la VRAM siguió en 4,0 GiB. La RAM no se sumó a la VRAM.

Dos lecturas seguidas del inventario en vivo devolvieron 6.322.806.784 y 6.321.868.800 bytes libres. El total no cambió: 16.329.850.880. La detección en ese proceso fue `nvidia-smi`, con una sola GPU de 4.294.967.296 bytes.

La misma función `hardware`, ejecutada con `nvidia-smi` fuera del PATH, devolvió `gpuDetection: unknown`, `gpus: []`, CPU conocida, RAM total positiva y disco no negativo. No escribió una VRAM de cero. Ese caso no se vio en el panel del proceso que sí tiene `nvidia-smi`.

Sigue fuera un equipo que solo tenga CPU.
