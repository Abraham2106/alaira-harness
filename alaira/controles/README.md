# Controles del bucle RSI (MOCK)

Ejecutar: `node --experimental-transform-types --no-warnings alaira/controles/run-controls.mts` (unos 45 s, sin red, sin GPU, sin claves). Imprime un recibo JSON con `label: "MOCK"`; sale con código 1 si algún control falla.

Ruta: `runCampaignFromConfig` real (diario, ledger, perfiles, compuerta R1-R5, informe) con protocolo v2, proposer `scripted` y el evaluador en proceso (`seams.evaluator`). El modelo actor es un guion que lee la persona del perfil evaluado; no pasa por el host DSH.

- **A**: la persona base pide prosa (defecto plantado), el proposer propone responder en JSON; la compuerta debe aceptar, promover y dejar deltas e informe.
- **B**: un cambio que reintroduce la prosa debe caer por R1; un arreglo con costo ×16 por R3 solo; una ruta fuera de superficie por R4.
- **C**: mata con SIGKILL un proceso hijo de la campaña (a mitad de una evaluación de candidato y justo después de registrarla), reanuda con el mismo `campaignId` y compara con una corrida limpia.

Los resultados son de fixtures, no de inferencia real.
