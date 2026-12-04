# WP2.3 — Confirmación de parada llama.cpp, 2026-11-06

Estado: avance parcial, WP2.3 y G2 abiertas.

## Problema y cambio

`LlamaCppLifecycle.stopOwned()` borraba endpoint y modelo antes de esperar la salida del hijo. Si `kill()` lanzaba o la espera de cinco segundos vencía, se conservaba el proceso pero se perdía la identificación del modelo residente. Ahora conserva ambos hasta confirmar salida, limpia el listener temporal incluso ante fallo y permite reintentar sobre el mismo hijo. No termina procesos globales ni modifica la selección de RTX 2050.

## Evidencia

- Vitest focalizado `packages/host/local-models/tests/llama-engine.spec.ts --maxWorkers 1`: 11/11 aprobados, incluidos dos casos nuevos sintéticos (timeout y excepción de kill), propiedad preservada y reintento confirmado.
- Primer intento impedido por EPERM al renombrar caché temporal de Vitest; ejecución autorizada fuera de esa restricción aprobada.
- Tipos host `tsc -b tsconfig.host.json`: EXIT=0. El lint completo de los dos archivos reportó incidencias previas en líneas fuera del diff (callbacks void/catch y narrowing async), además de tres incidencias del cambio ya corregidas; no se declara aprobado. Lint staged y hooks normales aprobados. Bundle generado 287,95 kB; el comando imprimió Build complete. Commit `effeafac69`, sin push.
- No se ejecutó inferencia ni descarga real de GPU y no se reinició el Harness activo para esta corrección.

## Límites y siguiente paso

Salida del hijo directo no certifica árbol vacío. Ollama confirma ausencia de modelo mediante `/api/ps`, pero mantiene un daemon. Antes de liberar una reserva durable se necesita un contrato de propiedad nativa que distinga daemon compartido, proceso propio y confirmación de descarga. CAS/epoch o expiración no sustituyen esa prueba. La cola actual sigue siendo in-memory; la reserva CPU existente no se presenta como GPU.

## Reversión

Revertir únicamente el cambio de `stopOwned`, los dos casos añadidos y su párrafo de README. No hay cambio de esquema, sesiones, pesos, configuración ni telemetría.


