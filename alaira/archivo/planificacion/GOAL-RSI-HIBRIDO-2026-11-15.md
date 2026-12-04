# Goal propuesto — automejora con arquitectura híbrida

Fecha: 2026-11-15. Estado: **activo** desde el 2026-11-15 por indicación del usuario. Es el objetivo vigente referido desde [GOAL-VIGENTE.md](GOAL-VIGENTE.md). Decisión de arquitectura: [ADR-D3](decisiones/ADR-D3.md).

## Objetivo

Demostrar, en Windows y con un modelo local fijo, que el ciclo de Alaira produce un perfil del harness que supera al harness base en una partición sellada, con el ciclo viviendo fuera del fork de DSH.

El objetivo se cierra con un resultado válido, positivo o negativo. Solo se afirmará mejora si los datos la respaldan.

## Ciclo

1. **Evidencia.** Evaluar el perfil activo en held-in y held-out; convertir los fallos de held-in en un paquete acotado (síntoma, checks fallidos, fragmentos de traza).
2. **Propuesta.** El proponente recibe ese paquete y la política de edición; devuelve K candidatos con su efecto esperado.
3. **Evaluación aislada.** Cada candidato se materializa desde el mismo digest base y corre en contenedor con las mismas tareas, repeticiones, semillas y tope de tokens.
4. **Decisión.** Aceptar solo si no empeora held-in ni held-out y mejora al menos uno, con cero violaciones duras, costo bajo el techo y ejecuciones completas. Rechazo con motivo registrado en cualquier otro caso.
5. **Despliegue.** El ganador se convierte en revisión nueva; el puntero activo cambia de forma atómica.
6. **Rollback.** Mover el puntero a un digest anterior. Un checkpoint sellado periódico puede forzarlo sin devolver resultados al ciclo.

## Experimento mínimo

- **Control positivo previo:** plantar un defecto conocido en el perfil base y comprobar que el ciclo lo corrige y lo promueve. Valida la tubería; no cuenta como resultado.
- **Modelo:** un GGUF identificado por SHA-256, mismo motor, contexto y temperatura.
- **Tareas:** al menos 80 propias con IDs opacos: 30 held-in, 20 held-out, 30 selladas, estratificadas. Las selladas quedan fuera de toda ruta legible por el proponente y llevan cadena canario.
- **Condiciones:** C0 (base sin ciclo), C1 (ciclo completo) y ablación (mismo ciclo aceptando todo, sin compuerta).
- **Presupuesto:** mismo tope de tokens, rondas y candidatos por ronda en C1 y en la ablación.
- **Semillas:** 3 del proponente por condición; 3 repeticiones del ejecutor por tarea.
- **Medida primaria:** éxito en la partición sellada del perfil final frente a C0, pareado por tarea, consultada una sola vez. McNemar exacto y bootstrap pareado, prerregistrados.
- **Criterio:** mejora si el límite inferior del intervalo al 95 % es mayor que cero. Reportar también inflación (ganancia held-out menos ganancia sellada), costo total y tasa de aceptación.

Con 30 tareas selladas solo se detectan efectos grandes; un resultado nulo no prueba equivalencia.

## Hitos

| Hito | Criterio de aceptación | Depende de |
|---|---|---|
| H0. Resguardar el trabajo | Fuentes del ciclo en commits de una rama; merge con upstream resuelto o abortado; `build:check` en verde. | Decisión del usuario sobre el merge en curso. |
| H1. Extraer el núcleo | Ningún import de `@deepseek-ai/*` en el núcleo, verificado por lint; sus pruebas pasan sin DSH instalado. | H0. |
| H2. Conector por contrato | El ejecutor corre tareas vía `dsh --profile sdk`; la suite de conformidad pasa en `0.2.1-rc.3` y `0.2.2-rc.3` sin tocar el núcleo; cero ediciones en `packages/core`, `packages/llm/llm` y `packages/api`. | H1; estabilidad del protocolo SDK. |
| H3. Controles nativos | Con modelo real: defecto plantado aceptado y promovido; candidato regresivo rechazado; caída durante la promoción restaura el digest anterior. | H2; GGUF completo en la raíz de modelos; GPU libre; imagen Docker fijada. |
| H4. Catálogo y prerregistro | Al menos 80 tareas con splits hasheados; partición sellada fuera del alcance del proponente; prerregistro con hash anterior a cualquier corrida. | Autoría de tareas. Puede avanzar en paralelo a H1–H3. |
| H5. Experimento | C0, C1 y ablación con 3 semillas; reporte con vectores pareados, intervalos, costo e inflación. | H3, H4; horas de GPU. |
| H6. Puente Hermit (opcional) | Un Evolver de Hermit propone un candidato desde un contenedor y pasa por la misma compuerta; Alaira funciona igual sin Python. | H2; Python 3.12, contenedor Linux, versión de Hermit fijada. |

## Restricciones heredadas

Telemetría y envío de sesiones apagados; `alaira.selfImproving.enabled = false` por defecto; GPU NVIDIA RTX 2050 sin fallback silencioso a la integrada; sesiones, homes y pesos del usuario intactos; atribución MIT de DeepSeek Harness conservada; sin push ni cuentas nuevas.

## Estado — 2026-11-15

**H0 cerrado** el 2026-11-16 (commit `7a472ee504`, rama `alaira/rsi-h0`; `build:check` en verde). **H1 en curso** desde el 2026-11-16: ver la sección Estado H1.

- Merge con upstream `0.2.2-rc.3` confirmado en `68bc52d39c` (resuelto por el usuario). Las fuentes del ciclo están restauradas en el árbol de trabajo pero **sin commit**; respaldo del stash en la rama `backup/stash-rsi-2026-11-15`.
- Adaptaciones a APIs de upstream: ejecución de tools por lotes (`ctx.tools.execute({ calls })`) en pruebas de tool-policy y remote-control; servicio `connection.authentication` y evento `webserver/authorize` en pruebas de HTTP aislado; `DriverError` conserva `failure` sin heredar de `LlmError`; claves de locale faltantes en `ui-model-selection` y `ui-deliverables`; `name` en el fixture de `SubagentActivation`.
- Cambio de semántica observado: una llamada cancelada antes de que el lote la despache ya no entra a la política ni deja registros de auditoría (no se ejecuta nada).
- Pins de integridad re-fijados tras revisar los cambios de upstream en `packages/bundle/base/cordis.patch.yml` y `packages/bundle/web-app/cordis.patch.yml` (filas Alaira y telemetría apagada intactas) y tras reconstruir cinco bundles.
- Verificación: `build:artifacts` 8/8; suites `packages/alaira` 356 aprobadas, 14 omitidas (Docker/live); `build:check` host aprobado, cliente con **un** error TS2883 en `ui-sidebar-files/tests/mount.client.tsx`, archivo idéntico a upstream, probablemente por el layout de `node_modules` (pendiente `pnpm install --offline`).
- Pendiente para cerrar H0: commit de las fuentes en una rama y `build:check` en verde.

## Estado H1 — 2026-11-16

- Repositorio independiente `alaira-core` (junto a `deepseek-harness`), sin dependencias de DSH ni de npm (`scripts/check-imports.mjs`): protocolo, ledger, compuerta, userland, perfil, tareas con puertos de host (`src/tasks/ports.ts`), proponente (contrato y minero) y bucle. 150 pruebas con `node:test` pasan; 9 se omiten por requerir Docker o git configurados.
- Los paquetes `packages/alaira/*` de DSH reexportan el núcleo mediante el alias `@alaira/core/*` sobre la salida de `tsconfig.alaira-core.json`; los bundles lo incrustan. Lo específico del host (plugins Cordis, `host-start`, evaluación con modelo, adaptador del proponente, pins de integridad) permanece en DSH.
- Pendiente para cerrar H1: verificación completa (`build:artifacts`, `build:check`, verificador de dependencias, suites) y commit en `alaira/rsi-h0`.

H1 cerrado el 2026-11-16: núcleo en `45f1645` y adaptación del fork en `01a4a97ac1`. Pasaron el verificador de imports y la suite independiente del núcleo; en DSH pasaron `build:artifacts` 8/8, `build:check` 2/2, verificador de dependencias, pins 3/3 y suite Alaira 356 aprobadas y 14 omitidas (fuera del sandbox, límite de prueba de 15 s). Una prueba adicional encontró imports de tipos externos sin resolver; se declaró el núcleo como dependencia local, se empaquetaron 75 declaraciones compiladas y se comprobaron sus tipos y 63 imports con NodeNext. Tras el cambio de dependencias se repitieron la compilación, los chequeos agregados, el verificador de dependencias, los pins y pruebas focalizadas. Los hooks del commit pasaron. Queda un archivo `packages/alaira/task-suite/src/native-workspace.js` previo y sin seguimiento, fuera del commit. Ver [inventario H2 y evidencia del SDK](evidencias/H2-inventario-sdk-2026-11-16.md).

H2 iniciado el 2026-11-16: un turno, el rechazo de ruta y la precedencia de patches pasaron con modelos simulados en ambas etiquetas limpias. La suite simulada del conector pasa 15 casos. El costo del evaluador permanece incompleto hasta acreditar la contabilidad de trabajo delegado; faltan aislamiento real, identidad verificable del runtime y generación reproducible. El fork restauró `agent-loop` de upstream en `dd0c4178b4`; quedan 20 archivos de delta en las tres áreas. Docker Desktop se inició y su motor respondió; aún no se ha integrado con el SDK. El GGUF Nemotron existe y su hash coincide con el histórico, pero no se comprobó su registro en la biblioteca ni se cargó. Ver [evidencia H2](evidencias/H2-inventario-sdk-2026-11-16.md).
