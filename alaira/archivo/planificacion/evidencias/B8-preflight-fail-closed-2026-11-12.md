# B8 — aislamiento Docker de superficies userland — 2026-11-12

Estado: aislamiento de código ejecutable implementado y probado con fixtures reales en Docker. El objetivo global del paper continúa **in_progress**; G1–G4 y la evidencia científica permanecen abiertas. No hubo campaña de modelo ni se demostró mejora de calidad.

## Implementación

- Preflight, invocación de tools, guards `agent/pre-step` y verifiers despachan únicamente mediante `UserlandIsolatedExecutor`. Falta de snapshot/runner, ejecución fallida o limpieza no confirmada se rechazan; no hay fallback a ejecutar código candidato como proceso hijo del host.
- El ejecutor de `self-improving` registra recibos hash-only en `EvaluationRuns` y delega a `DockerEvaluationRunner`, que requiere una ruta absoluta al cliente Docker y un ID local de imagen inmutable `sha256:...`.
- El bundle Web pasa `ALAIRA_EVAL_DOCKER` y `ALAIRA_EVAL_IMAGE` a `evaluationDocker` si se proporciona cualquiera; el schema exige el par completo y lo valida. La fila sigue `disabled: true` y `enabled: false`.
- El host Web verifica pins SHA-256 de 12 artefactos de runtime (CLI, patches base/Web y paquetes Alaira) contra un root host. `Iniciar Harness.ps1` proporciona `ALAIRA_KERNEL_INTEGRITY_ROOT` y aborta si falta el artefacto compilado marcador. El propio paquete verificador no tiene firma externa; esto es detección de drift contra los pins de esta build, no secure boot contra un administrador que modifique coordinadamente el verificador y sus entradas.
- Cada invocación usa un contenedor desechable sin red, raíz de solo lectura, usuario no-root, capacidades eliminadas, `no-new-privileges`, límites de memoria/CPU/PID y tmpfs nuevos para `/work` y `/tmp`, sin mounts del host. Solo se copian a `/work` los artefactos del profile cuyo SHA-256 coincide y cuya ruta queda dentro de la raíz.
- Node se ejecuta con `--permission`, lectura permitida solo de `/work` y escritura solo de `/tmp`. Es defensa en profundidad; Docker constituye la frontera del sistema operativo. Las herramientas con efecto `process`, `network` o `admin` se rechazan antes de su test.
- Los efectos userland no autorizados se guardan como `candidate_preflight` fallido y como rechazo del candidato con razón `I3` en el journal hash-chained y el ledger. El registro incluye solo el nombre de tool y el efecto, sin el script ni sus datos.
- El patch del bundle Web ahora acepta `ALAIRA_EVAL_DOCKER` y `ALAIRA_EVAL_IMAGE` para `evaluationDocker`. Deben venir ambos; el schema valida ruta absoluta e ID inmutable. Las variables solo configuran el runner: la fila de self-improving sigue `disabled: true` y `enabled: false`.
- `CampaignEvaluator.toProposerView` y las proyecciones de `host-start`/`loop` entregan solo métricas y trazas held-in. La proyección valida que cada traza pertenezca a `heldIn`; `assertProposerSafePayload` rechaza `heldOut`, `sealed`, `partitionMetrics`, `seeds` y sus variantes de métricas/tareas. El proponente no recibe agregados, hashes de partición ni semillas.

## Verificación local

- Imagen: `node:24.22.1-alpine3.23`, fijada por ID local `sha256:d2815da25ecf999b4562d2b66e96ebc1fb0e1ceb037d97fa265f9c6c3f489875`.
- `packages/alaira/userland/tests/docker-isolation.spec.ts`: **1/1 pasó** usando Docker real y el timeout de 120 s declarado por la prueba. El fixture ejecutó preflight, guard, verifier e invocación de tool; comprobó que no se heredó el secreto del host, que Node denegó proceso/lectura externa/escritura en `/work`/red, que los decoys `D_ho.json`/`D_sl.json` y el ledger SQLite host no aparecieron en `/work`, que el digest del ledger quedó igual, y que los cuatro recibos quedaron `completed`, con `cleanupConfirmed: true`, hash SHA-256 y sin guardar el script.
- `packages/alaira/userland/tests/userland-executable-surfaces.spec.ts` + `evaluation-overlays.spec.ts`: **11/11 pasaron**.
- `packages/alaira/self-improving/tests/host-start.spec.ts`: **9/9 pasaron** con la misma configuración Docker, incluida la invocación de tool y el rechazo de `process`.
- `packages/alaira/self-improving/tests/self-improving.spec.ts`: **18/18 pasaron**, incluida la denegación y el registro de efecto `process` como I3.
- `packages/alaira/harness-profile/tests/kernel-integrity-defaults.spec.ts`: **3/3 pasaron**, incluida la correspondencia de los pins con los artefactos actuales.
- Loader real: tamper previo al inicio y raíz host con pins pasan sus pruebas negativas/positivas **2/2**; Docker par completo/incompleto/invalid y flag apagado **4/4**.
- `tsc -b packages/alaira/harness-profile packages/alaira/userland packages/alaira/task-suite packages/alaira/self-improving apps/cli`: **EXIT 0**; `tsdown` de `harness-profile`: **EXIT 0**, `lib/index.js` 23.24 kB.
- Pares de traducción de `harness-profile` y `self-improving`: **1/1 cada uno**; sintaxis de `Iniciar Harness.ps1`: limpia; `git diff --check` de archivos tocados: limpio. El check global aún informa una línea en blanco final preexistente en `packages/client/ui-settings-models/src/client/LocalChatControls.module.css:32`.
- Después de las pruebas no quedaron contenedores etiquetados `alaira.evaluation` ni directorios fixture temporales.
- Prueba adicional del Loader: `apps/cli/tests/alaira-self-improving.spec.ts -t "Docker pair|Docker configuration|INVALID_DOCKER"`: **4/4 pasaron**. El par válido parsea a través del Loader pero `start()` sigue rechazado por `self-improving-disabled`; faltante de ejecutable, faltante de image ID y config Docker inválida fallan antes de despachar modelo.
- La expresión exacta del patch Web se evaluó con variables ausentes, par completo y par parcial: los tres resultados fueron los esperados. El par parcial produce objeto incompleto para que el schema lo rechace.
- `verify-translation-pairing.ts packages/alaira/self-improving/README.md`: **1 par consistente**. `git diff --check` sobre los archivos tocados: limpio.
- Suite enfocada tras endurecer la frontera del proponente: `kernel-integrity-defaults.spec.ts`, `partitions-campaign.spec.ts`, `miner-proposer.spec.ts` y `self-improving.spec.ts`: **33/33 pasaron**, incluido rechazo de una traza held-out inyectada dentro de `heldIn`. Loader Docker config: **4/4**. TypeScript build graph de harness-profile/task-suite/proposer/self-improving/CLI: **EXIT 0**; `harness-profile` `tsdown`: **EXIT 0**. Pares de traducción task-suite/proposer: **2/2 consistentes**.
- Suite completa por proceso `apps/cli/tests/alaira-self-improving.spec.ts --reporter=dot`: **25/25 pasaron**, duración reportada 484.68 s. Incluye flujos Loader, promoción/rollback y proceso sealed con fixtures; no ejecuta inferencia ni requiere servicios externos.

## Seguimiento de integración local — launcher y Web — 2026-11-12

- `Iniciar Harness.ps1` ahora configura `ALAIRA_EVAL_DOCKER` + `ALAIRA_EVAL_IMAGE` solo si encuentra la imagen local fijada por digest `sha256:d2815da25ecf999b4562d2b66e96ebc1fb0e1ceb037d97fa265f9c6c3f489875`, usando el mismo endpoint Docker del runner. No hace pull; si Docker o la imagen no están disponibles, elimina ambos valores y sigue con self-improving apagado.
- `docker --host npipe:////./pipe/dockerDesktopLinuxEngine image inspect ...` devolvió el digest esperado; el parser PowerShell dio sintaxis válida. El launcher anunció el runner listo y confirmó que Alaira permanece apagado por defecto.
- El intento de modo compilado en `3080` terminó con `EADDRINUSE` porque el puerto ya tenía un listener. No se detuvo ni inspeccionó ese proceso. La petición HTTP sin token recibió el mensaje de autenticación de Web; no se atribuye esa respuesta a una instancia iniciada por este pase.
- `Iniciar Harness.ps1 -Desarrollo -SinNavegador` anunció `dsh web` listo en loopback `3081`; el token se redactó en salida. `tsc -b tsconfig.client.json` reportó cero errores y Vite construyó 512 módulos, con advertencia de chunk >500 kB. La instancia de esta sesión se cerró con Ctrl+C; no quedó listener en `3081` ni contenedor `alaira.evaluation`.
- No se autenticó ni inspeccionó visualmente la interfaz, no se llamó a un modelo y no se ejecutó una campaña. Falta una verificación UI autenticada por un puerto libre y validar la ruta compilada completa.

## Seguimiento: bundle runtime de userland — 2026-11-12

- La revisión del runtime encontró una discrepancia que las pruebas de fuente no detectaban: `packages/alaira/userland/src/tool-preflight.ts` ya enviaba preflight al ejecutor Docker, pero el paquete realmente importado por self-improving (`userland/lib/index.js`) conservaba una implementación anterior que lanzaba el test como proceso hijo del host para efectos `read-only` y `workspace-write`.
- El bundle existente estaba limpio y su SHA-256 coincidía con el pin anterior `27b983342d6b788aa588b5ee7c2110c9e8d25d1c16d77e4807e0c8cac8d2e950`. Se reconstruyó desde `lib/types/index.js` con el `tsdown` ya instalado localmente: **EXIT 0**, `lib/index.js` 54.99 kB. Corepack no pudo iniciar `pnpm` porque no había acceso a `registry.npmjs.org`; no se descargaron dependencias.
- El bundle nuevo usa `executeUserlandCode(options.executor)` para preflight y tools; su hash `6a85e971d2332143c055ff9abb647d46f8857b7c0c62c4830164242e0f5f4b5a` quedó registrado en `harness-profile/src/integrity.ts`. `tsc -b packages/alaira/harness-profile` y su `tsdown` terminaron con **EXIT 0** (23.24 kB).
- `docker-isolation.spec.ts` importa `../lib/index.js`, así que el test ejerce el paquete compilado usado por runtime. El archivo `private/ledger.sqlite` ahora es una base válida creada por el paquete de producto `ExperimentLedger`, con un registro/tip de control. Con Docker Desktop local y la imagen ya presente, sin pull: **1/1 pasó**. El contenedor no pudo leer el SQLite host en `/work`, su intento de escritura se denegó, el SHA-256 del archivo quedó intacto y el ledger reabierto conservó el mismo registro y tip; también confirmó guard, verifier, tool y cleanup de los cuatro recibos.
- `kernel-integrity-defaults.spec.ts` + `host-start.spec.ts`: **11 pasaron, 1 omitido** (el caso Docker de host-start porque esta invocación no configuró ese seam); duración total 94.16 s. El test Docker dedicado sobre el bundle compilado pasó aparte.
- Tras separar los imports runtime/type del test, la prueba Docker sobre `lib/index.js` compilado volvió a pasar **1/1**. `docker ps -a --filter label=alaira.evaluation` dio **0 contenedores** y el SHA-256 del bundle coincide con el pin.
- El resultado corrige el bundle y la prueba de integración; I1–I3 siguen parciales según los ataques aún pendientes indicados abajo. No es evidencia de mejora del modelo ni reemplaza una campaña científica.

## Seguimiento: Web compilada en home aislado — 2026-11-12

- El puerto 3082 estaba libre. Se lanzó `apps/cli/lib/bin.js web --host 127.0.0.1 --port 3082 --no-open` con Node 24 del repo, `DSH_HOME` y `DSH_WORKSPACE_ROOT` temporales bajo `.runtime`, raíz de integridad explícita, telemetría apagada y variables de credenciales retiradas. El CLI compilado anunció `dsh web` listo; el token de sesión quedó redactado.
- La petición HTTP autenticada no llegó al listener: desde sandbox, Windows denegó el socket; con ejecución local elevada, la conexión expiró sin respuesta. Esto no confirma que la ruta autenticada falle ni que funcione; la verificación UI completa sigue pendiente.
- Se detuvo el proceso de esta sesión con Ctrl+C, se verificó que 3082 no tenía listener y se eliminó solo el home temporal que se acababa de crear. El listener preexistente en 3080 no se tocó.

Comando de integración ejecutado desde `deepseek-harness`:

```powershell
$env:ALAIRA_EVAL_DOCKER = (Get-Command docker).Source
$env:ALAIRA_EVAL_IMAGE = 'sha256:d2815da25ecf999b4562d2b66e96ebc1fb0e1ceb037d97fa265f9c6c3f489875'
node 'node_modules/vitest/vitest.mjs' run packages/alaira/userland/tests/docker-isolation.spec.ts --reporter=dot
```

## Pendiente para cerrar B8 y el objetivo global

- El launcher ya configura el seam de Docker con la imagen local fijada por digest y sin pull. El producto compilado anunció listo en 3082 con un home aislado, pero la petición autenticada no fue verificable por el límite de loopback del entorno. En 3080 el arranque chocó con `EADDRINUSE`; ese listener no se tocó. `host-start` se probó pasando `evaluationDocker` explícitamente.
- I1 está **parcial**: la ruta estándar local detecta cambios en 12 artefactos antes del dispatch; falta una raíz firmada/solo lectura independiente que proteja el propio verificador y completar ataques de edición fuera de Σ.
- I2 está **parcial**: el contrato API y las proyecciones del host impiden que el proponente vea agregados, hashes y semillas held-out/sealed; la prueba Docker confirma que los decoys host-only no se montan en `/work`. Falta demostrar separación proposer/evaluator y probar el despliegue con sus almacenes reales de particiones. I3 queda parcialmente probado: el contenedor de runtime compilado no ve la base SQLite válida de `ExperimentLedger` en el host; escritura denegada y hash/tip sin cambios. Inspección estática del patch Web confirma que self-improving apunta a `DSH_HOME/alaira/experiment.sqlite`; la fila permanece desactivada por defecto y el servicio `alaira-experiment` solo guarda configuración. No se verificó una base activa en ese home. También faltan escritura fuera de Σ y evasión mediante CLI con denegación y registro.
- No se ejecutaron gates de modelo, comparaciones con baseline ni campañas/semillas/familias del paper. No hay resultado de mejora que reportar.
