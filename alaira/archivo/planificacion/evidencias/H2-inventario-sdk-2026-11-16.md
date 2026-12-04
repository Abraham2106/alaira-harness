# H2 — Inventario del conector y del delta del fork

Fecha: 2026-11-16. Comparación local de `alaira/rsi-h0` con `upstream/master` en `39163dd30f703a79079e2d2446545cff3c453738`. No es una certificación de las versiones publicadas.

## SDK

El perfil `dsh --profile sdk` expone JSON-RPC delimitado por líneas sobre stdio. `initialize` recibe directorio, proveedor, modelo y, opcionalmente, `maxTokens` y `reasoningEffort`. `session/prompt` devuelve un `messageId`; el cliente correlaciona el evento `agent/inbox/spliced` con ese recibo y espera `session.status` en `idle`. Los eventos `assistant/message` aportan contenido y uso; `turn/end` aporta el resultado de la vuelta. Los parámetros de semilla y temperatura no figuran en el `initialize` de esta versión.

El núcleo contiene un ejecutor experimental, pruebas con proceso simulado y una prueba opcional que arranca el CLI SDK real con el adaptador simulado de un checkout local. En copias limpias de las etiquetas `dsh-v0.2.1-rc.3` y `dsh-v0.2.2-rc.3`, esa prueba pasó un turno de texto con conteos, el rechazo de un proveedor inexistente y la precedencia de un patch posterior que desactiva el adaptador. El caso también pasó antes en el checkout del fork basado en 0.2.2, con una versión anterior de la prueba. Esto no acredita un modelo real ni la conformidad completa de las dos versiones de H2. El ejecutor rechaza parámetros de generación que no puede aplicar, exige terminación `completed` y marca el uso incierto como incompleto. Aún faltan confinamiento real, fijación de bytes del runtime y patches para comparabilidad, aplicación verificable de semillas y controles de herramientas y autoridad. Directorios temporales no son aislamiento. No ejecutar candidatos no confiables mediante este ejecutor.

El conteo actual solo acumula mensajes de la sesión raíz. El servidor informa de algunos subagentes en proceso y explícitamente excluye las ejecuciones remotas de `subagent.finished`; por tanto, no se ha acreditado el costo completo de una ejecución con delegación. Desde el commit `37bdc6c` el evaluador marca ese costo como incompleto, incluso cuando observa uso de la raíz. El protocolo y la configuración de evaluación deben impedir la delegación o contabilizarla de forma verificable antes de usar R3.

El commit `d011fcc` del núcleo corrige la comprobación del tamaño máximo de una línea JSON-RPC completa; la suite simulada del conector pasa 15 pruebas. La prueba real ampliada quedó en `a0667c2`. El commit de H1 del fork documenta la revisión anterior `45f1645`; el fork se actualizó a `37bdc6c` en `dd0c4178b4`.

El aislamiento Docker existente crea un contenedor con `--network=none`, raíz de solo lectura, usuario sin privilegios y `/work` temporal; ejecuta comandos acotados mediante `docker exec`. No ofrece todavía un transporte JSON-RPC bidireccional de larga duración ni acceso al servicio del modelo. Para correr el agente SDK dentro del contenedor hace falta definir y verificar ambos, incluida una vía limitada al modelo que no dé red arbitraria al candidato. Reutilizar el home temporal actual no satisface ese requisito.

Al inicio de esta sesión `docker version` no pudo conectar con el motor, tampoco fuera del sandbox. Se inició Docker Desktop y el motor respondió con versión 29.1.3; la imagen local `alaira-evaluation:local` tiene ID `sha256:ac3387dcb5852759628d7f4595394601c0d501e0dbe466abf8dea1b8029e1031`. Esa imagen existente no acredita por sí sola que contenga DSH ni que implemente el transporte SDK confinado. Existe `.runtime/g2-weights/Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf` con 6.180.446.208 bytes y cabecera GGUF versión 3. Su SHA-256 actual `c8af2b8aea10a690a1d9491db744a9446660173cb38fc489612b556615a69612` coincide con la evidencia histórica `Nemotron-llamacpp-2026-10-24.md`. No se ha comprobado su registro en la biblioteca actual; la existencia del archivo no acredita que esté disponible para H3. No se cargó el modelo en esta sesión.

Con esa imagen y el motor activo, `test/tasks/isolation.test.ts` pasó 6/6, incluyendo aislamiento de archivos/red/privilegios, límites de salida y limpieza tras cancelación o deadline. Estas pruebas cubren el runner Docker existente, no el proceso SDK ni el acceso al modelo.

## Delta en áreas que H2 debe dejar intactas

Inicialmente había 21 archivos distintos respecto de la referencia indicada. El commit `dd0c4178b4` restauró el `agent-loop` de upstream y dejó 20 archivos:

| Área | Archivos | Contenido y consumidores identificados |
|---|---:|---|
| `api/session-controller` | 10 | Admisión de prompts consumida por `alaira/tool-policy`; notificación de vista y selección condicional consumidas por `host/local-models`; documentación y pruebas asociadas. |
| `core/session` | 1 | Registro del evento persistido `artifacts/revision`, consumido por `client/ui-deliverables`. |
| `core/tool-executor-ptc` | 1 | Cambio en prueba. |
| `core/tools` | 5 | Observación asíncrona de finalización `tools/settled`, usada por `alaira/tool-policy`, más documentación. |
| `llm/llm` | 3 | Semilla en opciones y evento `llm/request-dispatch`; este último es emitido por `llm-pi-ai` y consumido por `host/local-models`, más documentación. |

Eliminar estos cambios exige identificar extensiones equivalentes, migrar consumidores y verificar seguridad, sesiones persistidas y comportamiento del producto. Una restauración mecánica a upstream no demuestra H2 y puede eliminar controles existentes. La prueba básica pasó en ambas etiquetas, pero la suite completa de conformidad aún no existe.

Para la restauración del `agent-loop` pasaron 94 pruebas focalizadas, el arranque SDK real del fork, `build:artifacts` 8/8, `build:check` 2/2, los tres pins y las comprobaciones de tipos. Los hooks normales aprobaron el commit; lint informó dos directivas oxlint de upstream innecesarias como advertencias.

En particular, `tools/execute` solo envuelve llamadas autorizadas que llegan al despacho; la observación `tools/settled` también recibe resultados anticipados, como denegaciones. Migrar esa auditoría requiere una cobertura equivalente de todos los resultados y de los errores de escritura, no solo mover el listener existente. La admisión remota y los eventos de vista también tienen consumidores activos y deben conservar su comportamiento antes de retirar los cambios de `session-controller`.

El único cambio en `core/tool-executor-ptc` elimina un caso de prueba sobre `justification` sin `sandbox_permissions`. El fork cambió deliberadamente esa semántica en `sandbox/sandbox/src/escalation.ts`, fuera de las tres áreas del criterio H2; restaurar solo la prueba de upstream la contradice. Su migración requiere decidir y verificar la semántica de los consumidores de sandbox en conjunto.
