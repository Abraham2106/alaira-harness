# WP1.3 / WP2.7 — Mediación de evaluación aislada

Fecha: 7 de noviembre de 2026, Costa Rica. Ejecución directa, sin subagentes. Commit `e426aa9d4a`, hooks normales aprobados, sin push. Incremento de biblioteca opt-in; no habilita sesiones generales de evaluación ni cierra G1/G2.

## Resultado

`ModelTaskEvaluator` conecta el `ModelDriver` prestado por el host con la auditoría existente y `EvaluationRuns`/`DockerEvaluationRunner`. El host suministra autoridad revocable; el modelo no elige origen, policy, imagen, flags, rutas, credenciales ni dispositivos. La única herramienta ofrecida es `run_isolated`, cuyo script se envía al contenedor fijado. No se consulta ni ejecuta el registro de herramientas generales del Harness.

Decisión persistida → revalidación de autoridad → despacho → resultado correlacionado. Fallar la escritura de auditoría bloquea la instancia, incluso tras recuperarse el writer. Se rechazan herramientas desconocidas, argumentos adicionales, JSON inválido, terminal ausente/duplicado y excesos de tráfico. No se registran argumentos ni cuerpos en auditoría.

Límites: ocho solicitudes de modelo, ocho herramientas, 1 MiB acumulado de mensajes/chunks/resultados serializados y señal de plazo de 120 segundos. Los scripts siguen limitados a 64 KiB y 30 segundos por la integración de runs existente. La cancelación se propaga; un driver no cooperativo permanece esperado, sin declarar quiescencia falsa. El motor/modelo prestado no se descarga ni se sustituye aquí.

La cola incorpora `claim(expectedId)` para no adquirir una intención ajena y `cancelQueued(id)` para cancelar solamente pendientes. Si otro trabajo tiene prioridad, se cancela la nueva intención sin despacharla. Un rechazo inesperado del backend conserva el rango en cuarentena con epoch incrementado; nunca supone memoria/procesos liberados.

## Evidencia nueva

- 19/19 comprobaciones seleccionadas aprobadas, sin omitidas: 12 del mediador y 7 de runs. Uno usa Docker real; el modelo sigue siendo un fixture explícito. Informe sanitizado: [WP2.7-mediador-tests-2026-11-07.json](WP2.7-mediador-tests-2026-11-07.json).
- Bundle final ejecutado con auditoría y runs SQLite reales: herramienta dentro del contenedor → stdout observado → segundo paso del modelo de prueba → verifier pass, seis registros de auditoría y limpieza confirmada. [Recibo del bundle](WP2.7-mediador-compilado-2026-11-07.json). `nativeModel:false`, `nativeContainer:true`, `baseline:false`.
- `tsc -b packages/alaira/task-suite/tsconfig.json`: EXIT=0. Lint focalizado: EXIT=0. Par EN/ZH registrado. Bundle final de 56,80 kB; compilación incremental del paquete con configuración explícita y `--no-workspace`: EXIT=0. La compilación previa desde la raíz tardó 102 s por generación Typert; no es tiempo de compilación exclusivo de esta biblioteca.
- Dependencias workspace enlazadas con `pnpm install --offline --ignore-scripts --frozen-lockfile --filter @deepseek-ai/dsh-alaira-task-suite`: EXIT=0, sin descargas ni scripts de instalación.

El primer intento dentro del sandbox no llegó a ejecutar pruebas por EPERM en la caché temporal de Vitest. El primer intento nativo posterior dio `unsupported` porque Docker estaba detenido; se conserva su informe privado en `.runtime/evaluation-mediator-docker-unavailable-20261107.json`. El inicio de Docker excedió su plazo de 30 s; una consulta posterior confirmó `running` y la imagen cacheada exacta, antes de repetir con resultado positivo. No se cambió la prueba para aceptar `unsupported` como éxito.

## Límites pendientes

Este incremento implementa el camino explícito de tareas de texto con herramientas aisladas; no es un proveedor de admisión para Agents/CLI, ni confina las herramientas existentes del host. Cada herramienta arranca un contenedor vacío: aún no hay workspace persistente entre llamadas ni materialización de fixtures de archivos/Git. El host debe proporcionar el prompt y conservar la identidad/configuración del modelo para una futura baseline reproducible.

La prueba no invocó ningún modelo nativo, no usó GPU y no acredita calidad, VRAM o rendimiento. El resultado del verifier conserva `synthetic`/`baseline:false`. Continúan pendientes inferencia real, modalidades de archivos/Git, agregación y UI, además del resto de WP2.3/WP2.7 y G2. QVAC sigue apartado; RC aplazado y DeepSeek oficial excluido de validación.

No se reinició la app del usuario, no se tocaron pesos/sesiones ni se habilitaron telemetría o envíos. Docker Desktop existente queda disponible; no se detiene el servicio global. No se publicaron remotos.

## Archivos y reversión

Código bajo `deepseek-harness/packages/alaira/task-suite/`: nuevo `src/model-evaluation.ts`, exports, extensiones puntuales de runs y sus pruebas, README EN/ZH y referencias/dependencias workspace; lockfile actualizado. No se modifica `core/agent-loop`, el perfil web, el motor nativo ni la admisión general de sesiones. El cambio previo de `scripts/alaira-api-web-smoke.mjs` queda fuera de esta entrega.

Reversión: dejar de llamar a la API opt-in y revertir solo su commit de biblioteca; conservar bases de auditoría y runs. No se cambia la versión ni el formato persistido. Intenciones canceladas y cuarentenas no se borran ni se reejecutan automáticamente.
