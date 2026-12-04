# Costos coherentes y presupuesto del proposer — 2026-11-12

Estado: avance local del goal; G1–G4 abiertas. Sin commit, push, modelo real, GPU ni llamadas API en esta unidad.

## Fallo reproducido

Una baseline con cuatro ejecuciones y 160 tokens de costo total atravesaba un presupuesto de 100: el loop sumaba promedios de partición (80) y llegaba a proponer. La regresión falló antes del cambio con `tau_par` en vez de `cost_budget`.

También se confirmó en código que una evaluación sin usage podía cambiar de unidad a milisegundos; el proposer no formaba parte del gasto acumulado. Esos mecanismos ya no se usan.

## Implementación

- `ModelTokenMeter` registra los tokens de entrada y salida de cada stream consumido. El último evento usage representa la llamada; no se suman múltiples eventos acumulativos de una misma llamada. El registro incluye llamadas, total observado y completitud. No toma ownership del driver.
- Uso ausente, inválido, interrumpido o incompleto conserva un límite inferior explícito, no un costo cero certificado ni una sustitución por tiempo. El uso parcial de una evaluación de varios pasos no se expone como usage completo.
- Las evaluaciones devuelven totales de tokens además de medias por partición. Sus errores tipados conservan causa y costo observado, incluyendo trabajo previo a la llamada fallida. El error de deriva conserva `BACKEND_DRIFT`.
- R3 compara totales completos de ejecución para baseline y candidata. Rechaza costos incompletos, negativos, no finitos o enteros no seguros. Nuevas decisiones y marcas usan `gamma-2`; no se reescriben los recibos `gamma-1`.
- El presupuesto acumulado incluye baseline, candidatas, MERGE y proposer, también cuando el JSON o el parche se rechazan. Es independiente de las ablaciones de R3. Los hooks de agent sin medición permanecen con costo no disponible; su integración de accounting sigue pendiente.
- Se registra `cost_start` antes de cada operación y `cost_observation` al liquidarla. La reanudación restaura el gasto observado y frena ante operaciones sin liquidar o costos desconocidos. Una excepción sin recibo medido queda marcada como desconocida y se propaga; no se inventa su consumo.
- Omitir `costBudget` significa sin techo configurado. Cero explícito impide empezar. Un costo desconocido termina con `cost_unavailable`. Al llegar o exceder el límite, no se abre más evaluación ni se promueve. Se conservan métricas de evaluaciones ya terminadas aun si agotaron el presupuesto.

## Verificación

- Siete archivos: **64 pruebas aprobadas y 2 omitidas**. Incluyen totales frente a medias, propuestas fallidas, ausencia y uso parcial, costo de llamadas fallidas, límites inválidos en R3, restauración del presupuesto y bloqueo por operación no liquidada. La prueba del proposer usa un worktree Git real y conserva los tokens de JSON inválido.
- Un primer conjunto ampliado detectó que el wrapper nuevo ocultaba el código de deriva al nivel exterior; se corrigió preservando el código tipado. El conjunto final anterior pasó después de esa corrección.
- `tsc -b packages/alaira/self-improving`: código 0. Lint de quince archivos aprobado mediante la comprobación principal y la corrección focalizada final de campaign-evaluator.
- Bundles de kernel-contracts, proposer, gate, task-suite y self-improving generados. Kernel usa el filtro del build de workspace; la primera invocación desde el subdirectorio buscó la configuración raíz con cwd incorrecto y no compiló. La invocación corregida terminó con código 0, sin reconstruir toda la aplicación.
- Probe del servicio compilado con Node normal: promoción, marca `gamma-2`, autoría preservada, **11 llamadas y 88 tokens**, incluidos **8 tokens del proposer**. Comprueba que todas las operaciones iniciadas tienen observación y que los totales concuerdan con las llamadas fixture.
- Seis pares bilingües consistentes, guía de migración conforme y doce documentos sin enlaces inválidos. Logs locales: `.runtime/goal-cost-lint-2026-11-12.log`, `.runtime/goal-cost-final-lint-2026-11-12.log` y `.runtime/goal-cost-compiled-host-2026-11-12.log` en la raíz del workspace.

## Límites y pendientes

El techo es una comprobación al liquidar una operación: una llamada en curso puede exceder el saldo. No certifica prepago ni interrupción exacta por token del proveedor. Un cierre durante una llamada deja gasto desconocido y bloquea la reanudación automática; reconciliar ese estado no equivale a fingir consumo cero.

La unidad actual es tokens de modelo, no dinero ni tiempo de CPU/Docker. El protocolo científico debe prerregistrar qué mide y reportar las demás dimensiones por separado. La prueba usa modelo fixture y composición `ctx.plugin`, todavía no Loader ni inferencia nativa/API. El build agregado sigue pendiente por los fallos previamente documentados. También faltan superficies no basadas en prompts, seguridad nativa, sealed independiente, recuperación/rollback completos, UI/exportación y el estudio C0–C7 con sus modelos, tareas, potencia y semillas. Ninguna de esas gates se declara cerrada.
