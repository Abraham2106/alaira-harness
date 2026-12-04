# 22 — Task suite y verifiers

Actualización 2026-11-05: catálogo/verifiers existentes conservados; nuevo DockerEvaluationRunner y recorrido CPU durable con verifier, sin inferencia ni baseline. Los resultados sintéticos de verificación no se presentan como baseline de modelo. Ver ../../planificacion/evidencias/Ola1-Docker-Ola2-runs-2026-11-05.md.


Estado 2026-11-07: implementación parcial. Catálogo/verifiers, runner CPU aislado y runs durables existentes; `ModelTaskEvaluator` en e426aa9d4a conecta un modelo prestado con herramienta aislada única y auditoría. 19 comprobaciones y recorrido del bundle con contenedor real aprobados; el modelo es un fixture, sin baseline nativa. Ver [evidencia y límites](../../planificacion/evidencias/WP2.7-mediador-aislado-2026-11-07.md). WP2.7/G2 abiertas; ninguna admisión general de evaluación habilitada.

## 1. Objetivo
Crear tareas reproducibles con verifiers deterministas, controles negativos y ejecución aislada para medir agentes sin entregarles autoridad del host.
La suite separa el resultado de la tarea, el estado del verifier y las métricas de ejecución.
Un resultado válido incluye la revisión/version exacta del caso evaluado.
El objetivo de la tarea define una sola fuente de verdad para cada criterio pass/fail.

## 2. Estado actual (archivos/símbolos verificados)

La lista siguiente conserva el diagnóstico inicial anterior a las entregas de noviembre; las afirmaciones de ausencia del catálogo/runner quedaron superadas por las actualizaciones anteriores. El estado vigente lo registra TASK-PLAN con sus evidencias, no esa ausencia histórica.
- `packages/test-support/` contiene soporte de tests/replay, no una suite de tareas de producto con verifiers.
- `packages/fs/`, `packages/shell/`, `packages/sandbox/` aportan seams de archivos, comandos y confinamiento existentes.
- `00-estado-actual.md` declara marks/verifiers de resultados ausentes; el fake driver solo prueba conformidad.
- RTX 2050 y baseline local se mencionan en evidencia del proyecto; esta spec no declara una métrica nueva ya medida.
- El repo tiene soporte de tests/replay, pero el runner y catálogo propuestos todavía no existen.
- `packages/test-support/llm-replay` prueba replay de modelos, no reemplaza los verifiers de tareas deterministas.
- El harness no puede inferir calidad general a partir del éxito en un único caso.

## 3. Alcance/exclusiones
Tareas deterministas sobre archivos, Git local y código inspeccionado como datos sin ejecutarlo; validar resultado con verifiers independientes. Excluir red, credenciales, repos externos mutables, despliegue, datos privados y promoción automática. No implementar ola 4.
El primer catálogo debe permitir tareas pequeñas, reiniciables y con entrada íntegramente versionada.
No agregar benchmarks que dependan de servicios externos o cuotas variables.
La tarea de Git solo usa repositorios locales de fixture con historial conocido.

## 4. Dependencias
Dos fases: comenzar catálogo y verifiers deterministas para archivos/Git local/código evaluable sin ejecutar candidato; integrar runs durables, recuperación y baseline cuando 13 entregue ownership/fencing/recursos. No son lanes totalmente independientes, pero el catálogo puede avanzar en paralelo.
La suite consume 13 para runs largas/repetición y baseline; desarrollar runner/medición dependientes de esos contratos después de acordar estados y cuarentena. G0/G1 siguen pendientes.
Definir presupuesto pequeño para el catálogo inicial; baseline de inferencia queda como fase posterior.

## 5. Modelo/interfaces propuestas vs existentes
Modalidades distintas. **ModelDriver** produce texto; tools se median en Host por allowlist fija y policy G1, sin shell arbitrario ni ejecución de tools por el propio driver. Verifiers confiables, de solo lectura, evalúan artefactos como datos; nunca `eval`, importan, compilan o ejecutan código candidato.
**AgentDriver/CLI** puede ejecutar candidato y subprocess propio; habilitar live solo con confinamiento OS observado que restringe escritura, lectura, red, procesos y escapes requeridos. `packages/sandbox/sandbox-windows-acl/README.md` documenta write/delete confinement, pero no read, network ni process visibility; por sí solo no satisface el requisito. Sin provider probado, modo `unsupported`.
Fixture propuesto: input/version/hash, modalidad, allowlist, workspace temporal, verifier confiable, límites, métrica y `pass | fail | error | unsupported`. Verifier documenta propiedad/límites; métricas declaran unidad, seed y versiones.

## 6. Flujo/estados
Fase catálogo: modelo entrega texto/diff; Host ofrece solo operaciones fijas allowlisted de archivos/Git local (status/diff/checkout fixture), sin permiso global ni arbitrary shell. Verifier confiable inspecciona artefactos como bytes/AST o datos, sin ejecutar candidato. Driver texto nunca ejecuta tools.
Baseline puede usar ese catálogo con ModelDriver existente y RTX2050/modelo ya instalado, sin descargas. Cualquier criterio que requiera compilar/ejecutar candidato pasa a modalidad confinada; sin provider OS probado, `unsupported`.
Fase CLI, tras provider OS específico con observaciones reales y pruebas negativas. Materializar fixture sin hooks/config local; verificar hash y separar entradas inmutables.

## 7. Seguridad/recursos
Por provider/plataforma declarar garantías observadas: write, read, network, child process, reparse/path, hardlinks, cleanup y GPU. README sandbox-windows-acl declara caller-readable files/sockets/process visibility permitidos y hardlink alias; no presentar NTFS ACL/worktree como aislamiento completo.
Negativos por modalidad: path/reparse traversal, symlink/hardlink escape donde aplique, network, child survivor, acceso fuera de workspace, credenciales legibles y orphan tras cancel. Si provider no prueba los controles requeridos, `unsupported`.
Verifier corre como código confiable, solo lectura y con authority mínima fuera del cwd alterable por candidato. Tareas que requieren red/procesos necesitan provider que los restrinja o quedan unsupported.
GPU usa ownership de 13; deadline/grace y unload observados requeridos; si no, recurso en quarantine y sin reutilización por vencimiento de lock.
El manifiesto nombra modalidad por tarea y declara exactamente qué aislamiento exige y qué provider lo acredita.

## 8. Persistencia/compatibilidad
Versionar suite, verifier, inputs y hashes; guardar evidencia mínima redactada y métrica con unidad/alcance. No persistir árboles temporales completos ni outputs privados. Cambio de tarea/verifier crea nueva versión identificable.
Almacenar referencias a logs por id de run solo si la retención y acceso están definidos por 08.
Cada reporte indica si el resultado fue medido en GPU, CPU o entorno sin backend.
Un reporte de modelo incluye modelo id/hash existente y parámetros de generación relevantes.

## 9. Fallos/cancelación/recuperación
Timeout/crash del candidato es error, nunca pass. Cancel define deadline/grace y termina solo el rango propio identificado; `packages/subprocess/subprocess/src/types.ts` ofrece `SubprocessHandle.terminate/waitForExit` para su rango, no confinamiento de autoridad general.
No admitir modalidad si no demuestra path confinement, proceso descendiente terminado, no acceso de red/lectura u otras garantías requeridas. `unsupported` no se cuenta como pass.
No marcar temp/GPU libres hasta confirmar proceso ausente y unload nativo. Si limpieza falla, marcar quarantined y no reutilizar workspace/recurso.
Distinguir fallo de limpieza del exit code del candidato y persistir cuarentena mediante el registro durable de 13.

## 10. Aceptación positiva/negativa
Positiva: ModelDriver genera texto; Host aplica solo file/Git local allowlist; verifier confiable decide hash/diff/criterios sin ejecutar candidato; baseline real usa modelo local RTX2050 instalado, sin nuevos permisos globales.
Negativa: driver no ejecuta tool/shell; candidato no accede fuera del workspace; path/reparse, network, child escape y orphan se prueban por provider. Criterio que exige arbitrary shell/ejecución sin aislamiento probado da `unsupported`.
Para CLI, permisos propios no satisfacen policy G1; outer policy y sandbox OS deben impedir bypass. Fake driver prueba contrato, nunca certifica nativo/sandbox.
Reportar métricas por tarea/modelo/config/seed; `unsupported` y controles negativos separados, no mezclados en pass rate.

## 11. Verificación/rollback
Fase A futura: verificar allowlist Host, verifier puro, negativos traversal/reparse y ausencia de ejecución de candidato. Fase B tras 13: CAS/fencing/quarantine, cancel, GPU ownership y baseline real con modelo existente RTX2050, lock y sin descargas.
Para CLI/live documentar provider OS/versión y resultados de write/read/network/process/reparse/orphan; si falta evidencia, bloquear modalidad. Conservar hash de modelo y separar load, TTFT, duración y score.
No se ejecutaron controles ni baseline. Rollback desactiva suite versionada, conserva evidencia y no toca compuerta ola4.
Ningún workspace efímero o ACL de escritura se documenta como sustituto de un token/proveedor con la garantía OS requerida.
