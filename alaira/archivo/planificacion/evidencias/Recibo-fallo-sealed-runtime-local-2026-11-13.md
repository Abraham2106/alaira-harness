# Recibo sealed e inventario del runtime local — 2026-11-13

## Implementación y verificación

Se incorporó `readFailureReceipt(checkpointId)` al runner sealed. Si una repetición falla después de consumir el checkpoint, el runner guarda un recibo numérico/identitario con el costo token-only, digests de comparación, conteos y outcomes parciales; no incluye texto del modelo ni instrucciones de tarea. El lector valida el esquema, el registro del checkpoint y los agregados. El recibo fallido no se interpreta como resultado de gate, y el presupuesto consumido impide repetir el query.

Verificación local:

- `tsc -b packages/alaira/task-suite/tsconfig.json packages/alaira/self-improving/tsconfig.json packages/alaira/harness-profile/tsconfig.json --pretty false`: EXIT 0.
- `partitions-campaign.spec.ts`: 13/13; incluye una repetición correcta y una repetición fallida, cierre y reapertura de SQLite, lectura del recibo persistido, rechazo como resultado completo y rechazo del reintento.
- `sealed-receipt.spec.ts`: 13/13; recibos parciales válidos, campos extra, digests/códigos/counts inválidos y contenido de tarea rechazados.
- `self-improving.spec.ts` + `partitions-campaign.spec.ts` tras el cambio de recibo R5: 31/31; la reapertura de SQLite detiene el mismo `campaignId` sin replay.
- `kernel-integrity-defaults.spec.ts`: 3/3.
- Bundles task-suite, self-improving y harness-profile reconstruidos. Pins: task-suite `400ac5cdc5e9379577ccd590a8bdbc5fb16cb2d4efe4a11305b5607c58f2a77d`; self-improving `97491dcb62e212ae75520d64d8d9f9a7c547ed8db6bc0bcf86aea1fa98a627cb`.

Esta evidencia usa drivers fixture. No prueba inferencia nativa ni calidad del modelo.

## Disponibilidad local observada

Observado el `2026-11-13T01:31:30-06:00` en Windows:

- El registro `${USERPROFILE}\AppData\Local\Alaira\models-root.json` configura `${ALAIRA_ROOT}\.dsh-home\models`; esa raíz no contiene archivos GGUF.
- La raíz predeterminada `${USERPROFILE}\AppData\Local\Alaira\models` contiene solo `10f698cb-fad2-4966-b53f-d24da4a6e00c.part` (499,258,072 bytes), no un GGUF completo.
- El home de smoke contiene `102f2a00a5bfc56d0706467830bda9e39fa5d7df1cd55e47291dd25b4b509140.gguf` (1,185,760 bytes); no se lo trató como modelo de producción ni se inició.
- No había proceso de inferencia local de Alaira, llama.cpp, Ollama, QVAC o LM Studio, ni listener en los puertos locales comprobados (1234, 5000–5001, 8080–8082, 11434).
- `nvidia-smi` reportó NVIDIA GeForce RTX 2050, 4096 MiB totales y 3468 MiB libres en esa observación.

No se cargó modelo, no se inició campaña, no se descargaron ni borraron archivos. La ausencia en la raíz configurada impide una baseline local reproducible en este estado; para ejecutarla se necesita registrar un GGUF completo existente y un engine local funcional. La revisión no demuestra que no exista un modelo en cualquier otra carpeta del equipo.
