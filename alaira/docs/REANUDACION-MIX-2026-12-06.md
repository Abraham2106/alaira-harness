# Reanudación entre ventanas de cuota y recibos de mix

## Mecanismo (núcleo, sin cambiar R1–R5 ni el evaluador)
`alaira-core/src/hosts/dsh-sdk/replay-journal.ts`, opción `replayJournal` de `DshSdkTaskEvaluator`, activable con `ALAIRA_REPLAY_JOURNAL=<ruta>` en `alaira/rsi-auditado.mts`.
- **Identidad**: tarea (id, versión, hash del manifiesto), bytes exactos del perfil, huella del evaluador (incluye la revisión del puente), proveedor, modelo y tope de salida. Cualquier diferencia obliga a ejecutar.
- **Cobertura**: la k-ésima evaluación con una identidad repite la k-ésima fila registrada; si no existe, se ejecuta y se registra. Las repeticiones no se colapsan.
- **Contabilidad**: se repite el costo originalmente gastado y la misma verificación y auditoría. Solo se registran filas con costo completo, estado pass o fail y auditoría completa. Las filas con digest alterado hacen fallar la carga.

Prueba de punta a punta (lanzador real, mock en loopback, 18 tareas × 2 evaluaciones):

| corrida | diario al entrar | solicitudes al proveedor | decisión | filas completas | tokens y llamadas por partición |
|---|---|---|---|---|---|
| A | vacío | 36 | rechazo R1 | 36/36 | iguales |
| B | 18 de 36 (ventana cortada) | 18 | rechazo R1 | 36/36 | iguales |
| C | 36 de 36 | 0 | rechazo R1 | 36/36 | iguales |

Pruebas unitarias: `alaira-core/test/hosts/replay-journal.test.ts` (identidad, orden y costo, filas incompletas excluidas, manipulación).

## Recibos existentes de mix (`dsh-api-v1-mix-r1`, `mix-r2`)
- `mix-r1`: la base tiene 18/18 filas completas (15 verificadas, 362 llamadas, 12 violaciones). El candidato tiene 3 completas, 3 sin costo completo y el resto sin empezar.
- **No son reutilizables**. Corrieron con el puente v1, que tiene el falso positivo de grep, y R2 juzgaría el candidato con él. Además, el almacén de evidencia guarda solo el estado, no el detalle de verificación que el proponente necesita de los fallos de held-in. Mezclar esas filas con una corrida v2 rompería la regla de no mezclar revisiones.
- `mix-r2`: sin recibos (el vigilante nunca lo lanzó).

## Cuándo correr mix
Una campaña mix completa con puente v2 cuesta del orden de 460 llamadas, según `mix-r1`. Con el diario puede repartirse entre ventanas sin repetir trabajo válido:

`ALAIRA_REPLAY_JOURNAL=C:/ah/wt/mono/.runtime/campaigns/mix-v2.journal.jsonl sh alaira/campanas/dsh-api-v1/run.sh <config-mix-v2>`

Cada ventana termina interrumpida y el siguiente arranque, con un id de campaña nuevo, repite lo hecho. No se relanza mix hasta decidir el reparto de cuota con eff-r1, que tiene prioridad en las ventanas de los próximos días.
