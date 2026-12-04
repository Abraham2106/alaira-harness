# Candidato rechazado y resultados durables — 2026-11-13

Recibo nativo: `deepseek-harness/.runtime/native-campaign-20261113-03/receipt.json`.
Comprobación de archivo: `deepseek-harness/.runtime/native-campaign-20261113-03/archive-verification.json`.

## Cambio realizado

Las campañas ordinarias antes guardaban agregados y limpiaban el snapshot del candidato rechazado. Ahora cada evaluación recibe una identidad propia, reserva y conserva filas por tarea/partición/versión/repetición y registra esa referencia en el journal. Se conservan verdictos, uso, costo y digests reales. Las interrupciones también transportan la referencia de evaluación; las reservas persistentes impiden replay de la misma identidad.

`ModelHarnessProfileStore.archive` retiene bytes/revisión por digest sin actualizar el índice de identidad ni el puntero. `register` mantiene su comportamiento de archivo más registro de identidad. El host archiva el perfil candidato antes de ejecutar su overlay, para que tanto rechazo como promoción puedan reconstruir exactamente la revisión evaluada. Archivar datos no certifica que una evaluación haya pasado el gate.

El launcher lee el journal y el almacén para incorporar las observaciones de base/candidato/merge a su recibo de campaña. La evidencia sigue del lado del host; la vista del proposer continúa restringida a held-in.

## Prueba nativa observada

- Dos identidades de evaluación distintas;5 filas de base pass y5 de candidato (4 pass,1 fail).
- Dos artefactos archivados del candidato; sus SHA-256 coinciden con el manifiesto.
- Reconstrucción mediante API pública `withSnapshot` después del cierre/limpieza de la campaña.
- Reapertura del almacén: la identidad por defecto y el puntero activo siguen en el digest de la baseline.
- Recibo `campaign-returned`, cleanup confirmado. No se promovió el candidato rechazado.

## Verificación focal

19 pruebas pasaron y1 se omitió en profile-store-pointer/host-start. Dos pruebas focales adicionales pasaron para recibo de interrupción, referencia durable y rechazo de replay. `tsc -b` de self-improving y harness-profile pasó; bundles y pins actualizados. No se atribuye una nueva comprobación agregada completa del repositorio a esta entrega.

## Alcance pendiente

La prueba nativa cubre un rechazo y reconstrucción exitosa; las interrupciones/replay tienen prueba fixture. No demuestra todavía aceptación/promoción nativa, crash/rollback nativo completo ni checkpoints sealed nativos. La ejecución C0–C7 y la validación científica conservan su alcance original.
