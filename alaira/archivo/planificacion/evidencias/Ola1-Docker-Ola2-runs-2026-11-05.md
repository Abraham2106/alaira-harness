# Checkpoint — aislamiento real y primer bloque de ola 2

Fecha: 5 de noviembre de 2026, Costa Rica. Commit: f97b72de02 sobre 775ea3ee73, alaira/main. Hooks normales aprobados; árbol de trabajo limpio al cerrar. Ejecución directa, sin subagentes.

## Entregado

- [x] Backend opcional Docker Linux probado desde este Windows. Se reutilizó Docker/WSL ya instalado y una imagen pública cacheada. Se construyó una imagen mínima sin configuración ni volúmenes heredados; no se descargaron imágenes ni pesos. No se crearon cuentas.
- [x] Imagen local inmutable por sha256, ejecutable Docker absoluto y endpoint local fijo. El candidato no elige flags, entorno, mounts, imagen ni GPU. Código por stdin, nunca shell de Windows.
- [x] Sin host mounts/red/GPU; raíz de solo lectura, UID 65534, cero capabilities, no-new-privileges, PID/IPC privados, 256 MiB, un CPU y 64 procesos. Lectura real de pids.max/memory.max, comprobación de privilegios efectivos, falta de rutas de red y negativos de lectura/escritura/symlink/hardlink.
- [x] Cancelación y deadline limpian el contenedor propio por ID, incluyendo descendientes. La creación/remoción incierta queda quarantined, sin fallback al acceso completo del host. Runtime/imagen ausentes antes de crear devuelven unsupported.
- [x] 64 KiB de script, 1 MiB de salida; límite probado con ASCII y Unicode. Estados distinguen cancelación, deadline y output-limit.
- [x] WP2.3 primer incremento CPU: EvaluationRuns usa SQLite separado con application_id/version, WAL/FULL, transacciones inmediatas y CAS por epoch. Un único run acquiring/running; cuarentena bloquea nueva admisión. Prioridad de usuario con ventaja acotada de cinco segundos; cuota de 10.000 filas por defecto.
- [x] Intención persistida por task@version y hash; nombre del rango guardado antes de crear. Comprobación del hash real, exclusión de doble lanzamiento y rechazo de resultados de un owner antiguo después de fencing. Solo hashes/observaciones, sin guardar scripts o stdout. Abrir la base no toma ownership ni reejecuta efectos.
- [x] Recorrido con bundle final: enqueue → claim → contenedor → verifier existente → resultado durable → reapertura verificada. La tarea text-greeting pasó, sin invocar un modelo ni declarar baseline.
- [x] 60/60 comprobaciones, cero omitidas en este equipo; cinco casos nativos Docker y controles de catálogo/cola. Tipos agregados host EXIT=0; bundle final 48,41 kB. Lint, espacios, registro bilingüe y guard de vendor aprobados.

## Archivos

Código: deepseek-harness/packages/alaira/task-suite/src/isolation.ts y runs.ts, exports/tipos, fixtures/isolation.Dockerfile, pruebas y README EN/ZH. No se modificaron agent-loop, motores, descargas, sesiones, UI, telemetría ni permisos del chat local.

Evidencias: Ola2-isolation-tests-2026-11-05.json y Ola2-run-durable-live-2026-11-05.json. Configuración del ejecutable/imagen y base de runs quedan en .runtime privada, fuera de Git.

## Alcance y pendientes

Se resuelve el backend de aislamiento para scripts CPU explícitamente enviados por el host a Docker Linux; no se afirma que Windows ACL aisle lecturas/red. Las sesiones de evaluación generales siguen sin proveedor de admisión y denegadas. No se habilitan tools del host ni se registran AgentDriver/CLI externos automáticamente. La integración con un modelo/tool mediator o con agentes CLI sigue pendiente.

WP2.3 completo sigue abierto: faltan ownership/quiescencia GPU, recuperación multiproceso y checkpoints/reintentos, cancelación de pendientes desde UI, liberación controlada de cuarentena y panel de runs. La prueba de owner obsoleto es de estado y está etiquetada como tal, no evidencia de aislamiento nativo. WP2.7 fase B inició con el recorrido CPU; faltan baseline de inferencia y agregación. No hay promoción/self-improvement activa.

El verificador conserva evidenceKind synthetic y baseline false porque el candidato es un fixture, aunque el contenedor y SQLite son reales. completed de proceso no equivale a pass de tarea. G1 original sigue abierta por su alcance histórico remoto; RC aplazado y apagado, DeepSeek oficial fuera de pruebas, aceptación manual local conservada. G2 no cerrada.

Referencia de opciones: https://docs.docker.com/reference/cli/docker/container/run/ . Docker daemon, kernel e imagen fijada forman la base de confianza; no se promete resistencia contra un administrador del host o una vulnerabilidad de esa base.
