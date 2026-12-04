# WP2.3 — Rango nativo obligatorio para llama.cpp, 2026-11-06

Estado: parcial. Este cambio no implementa todavía la reserva durable de GPU.

## Relación con el WBS

WP2.3/spec 13 exige que un rango propio vacío se confirme antes de liberar GPU. El incremento anterior esperaba el rango del provider, pero permitía su fallback de proceso/árbol más débil. Se añade un requisito explícito en la operación de spawn para impedir presentar ese fallback como prueba nativa suficiente.

## Cambio

`SubprocessSpawnSpec.requireOwnedRange` exige propiedad OS que retenga descendientes después de salir su líder. subprocess-local rechaza antes de spawn cuando selecciona fallback; el spawner de fallback también rechaza llamadas directas. subprocess-ssh rechaza antes de cualquier asignación remota. Los requests sin esta opción mantienen su comportamiento. El lifecycle de llama.cpp la solicita siempre. No es confinamiento de archivos/red ni ownership GPU durable.

El contrato, los READMEs de ambos providers y la guía de actualización reflejan la condición. No se agrega otra implementación de procesos, no se cambian motores ni pesos y no se reinicia el Harness del usuario.

## Verificación actual

- Dos casos del nuevo owned-range.spec.ts aprobados en Windows: rechazo de fallback antes de llamar al spawner (también tipo inválido), y ejecución de Node mediante provider nativo con requisito estricto, salida y rango vacío confirmados.
- SSH: 1 aprobado, 16 omitidos; requisito/tipo inválido rechazan sin una sola llamada remota. La suite SSH general está excluida en Windows por sus casos POSIX; se usó configuración temporal con los plugins estándar y filtro a ese único caso sin red.
- Primera combinación con llama-engine: 14 aprobados, 2 fallidos por fallo de inicio de thread de PowerShell y timeout durante presión de memoria. No se presenta como suite aprobada. La compilación host global fue detenida explícitamente por falta de memoria; no se declara pasada.
- Tipos acotados de los cuatro paquetes afectados: EXIT=0. Type-equiv: 494 bloques y 494 derivados equivalentes; guía de actualización conforme. Pares registrados.
- Lint inicial detectó indentación del archivo nuevo, corregida. Lint staged y hooks normales aprobados (con tres avisos de supresiones existentes innecesarias en este modo). Commit `f462bfd25c`, sin push.
- Los dos casos de extracción que fallaron por presión de memoria aprobaron en repetición acotada: 2 aprobados, 12 omitidos. No hubo cambios de código para lograrlo.
- Bundles aprobados: subprocess-local 142,85 kB total incluyendo runner/output; subprocess-ssh 14,97 kB; local-models 287,75 kB. Los intentos iniciales desde package config fallaron en descubrimiento de workspace y no se presentan como builds aprobados.
- Perfil web oficial aislado aprobado: cuatro drivers cold, settings/rollback, auth fence, herramienta permitida/denegada y auditoría. Modelo sintético, sin cargar GPU; proceso finalizado y home eliminado. Evidencia `Ola2-rango-estricto-web-2026-11-06.json`.

## Pendiente del objetivo

Sigue faltando la reserva durable GPU con CAS/epoch, control entre instancias, cuarentena y recuperación, coordinación de los demás motores y baseline nativa. WP2.3/G2 permanecen abiertos. No se modifica G1 ni se adelanta G3/G4.

## Reversión

Revertir este incremento de flag/guards/docs/pruebas; mantener el cierre administrado anterior. No hay migración de datos ni cambios de sesiones. La guía se retira si se revierte la condición de startup.
