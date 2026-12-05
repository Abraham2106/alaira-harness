# Protocolo: Compactación y recuperación del contexto

Esta propuesta valida únicamente el [ADR-005](../decisiones/005-context-handoff.md). No reemplaza el catálogo aprobado ni cambia una regla de producción. Los ensayos sintéticos y las corridas de inferencia se reportan por separado.

### Ensayo
Construir una tarea de varios pasos donde una ruta y un resultado anterior sigan siendo necesarios tras el corte de contexto. Añadir un control breve donde reiniciar no debería ayudar. Mantener iguales tareas, ruta, presupuesto y herramientas. Incluir una detención o interrupción controlada con artefactos locales de prueba, sin abrir ni copiar sesiones del usuario.

### Evidencia operativa
Medir éxito final, repeticiones de acciones, tiempo de recuperación, tokens de resumen y relevo, y si el agente preservó los hechos necesarios. Confirmar que las acciones ya completadas no se repitan por error y que el verificador siga fuera del control del agente. Conservar la versión del formato de relevo en el recibo.

### Rollback
Desactivar la variante de relevo y volver a la política base si se pierden referencias, se duplican acciones o aumenta la latencia sin ganar éxito.

### Fixture sintético del contrato v1

Desde la raíz, con Node 24:

```sh
node --test alaira/docs/protocolos/fixtures/context-handoff/handoff.test.mjs
```

El candidato, representado como JSON, solo selecciona identificadores conocidos. Un hecho exige incluir el comprobante al que ya estaba ligado en el registro del verificador. Los pasos y el objetivo vienen de ese registro, no del candidato. El saldo se calcula como el límite original menos los cargos asentados; es una lectura, no una reserva. Retomar el trabajo requeriría consultar el mismo control de permisos y el saldo vigente antes de ejecutar cada acción. El paquete no contiene permisos ni los puede restablecer.

La prueba solo emite identificadores sintéticos y contadores; rechaza campos inesperados y no refleja el texto recibido en errores. No lee contenido de archivos o sesiones, ni copia salidas o credenciales. Se presupone un registro confiable que asigna identificadores opacos; el formato no protege secretos puestos en esos identificadores ni oculta qué identificadores válidos se eligieron. No hay integración con el lanzador ni compactación real. Los resultados no validan ahorro de tokens, latencia, ni calidad de recuperación; el ensayo con modelo y tareas largas sigue pendiente. N3: 0.

### Ensayo A/B tras reinicio real del proceso de prueba

```sh
node --test alaira/docs/protocolos/fixtures/context-handoff/handoff.test.mjs alaira/docs/protocolos/fixtures/context-handoff/restart.test.mjs
```

Las dos variantes preparan el mismo recibo en directorios temporales separados y el primer proceso termina. Se arranca otro proceso Node para intentar completar el paso. El control simula un reinicio que descarta contexto; la variante estructurada recupera el ID del recibo y comprueba sus bytes contra el SHA-256 guardado antes de la interrupción. El segundo proceso nunca vuelve a preparar el recibo ni emite permisos: lee el permiso vigente del registro. Cada intento arranca sin variables del entorno heredadas.

El registro guarda límites, cargos, recibo y pasos completados. El paso final y sus cargos se escriben juntos mediante reemplazo del archivo bajo un bloqueo entre procesos. La prueba incluye manipulación del recibo y del candidato, revocación previa a la recuperación, agotamiento del presupuesto y reintento secuencial y simultáneo. Los cargos de tokens son números programados, no mediciones. El registro es confiable en este ensayo, no está autenticado. El reinicio inicial es una salida controlada; las pruebas adicionales interrumpen la publicación del registro en puntos precisos. No se simula un corte de energía ni se garantiza durabilidad física. No hay efectos externos que reconciliar. Este A/B prueba el mecanismo de persistencia, no compara la calidad de estrategias reales en DSH.

### Interrupción de la escritura y repetición

El mismo comando prueba tres puntos de salida abrupta del escritor: tras dejar un archivo temporal incompleto, tras escribirlo completo sin publicar, y tras el reemplazo atómico sin confirmar al llamador. Mientras quede un bloqueo huérfano, un nuevo proceso no toca el estado. La prueba controla en exclusiva su directorio y, una vez comprobada la salida del escritor, retira el temporal y el bloqueo. Antes del reemplazo el paso se puede completar una vez; después, el paso ya está liquidado y no se vuelve a cobrar. No se implementó recuperación automática de bloqueos ni reconciliación de efectos externos.

### Controles DSH sin credenciales

En un checkout completo con dependencias instaladas, usar las pruebas de regresión de DSH con su proveedor de replay de prueba:

```sh
pnpm run test:expected apps/cli/tests/profiles/headless/tests/workspace-context-resume.expected.e2e.ts apps/cli/tests/profiles/headless/tests/semantic-checkpoint.expected.e2e.ts
```

El primer control abre una sesión de prueba persistida y verifica que una instrucción modificada offline reemplaza la anterior sin duplicar la base. El segundo prepara un evento de herramienta de resultado desconocido, abre la sesión de prueba persistida e inspecciona el checkpoint que genera DSH. Ambos usan sus propios directorios temporales y entradas guionadas, no un proveedor remoto ni sesiones personales. Son controles del comportamiento base de DSH, no una comparación de este relevo o una medición de calidad. Mantenerlos separados de los ensayos de ADR-005 y de las futuras corridas emparejadas con tareas largas y un control breve.

Verificación del 5 de diciembre de 2026: Linux x64, Node 24.22.3, Vitest 4.1.12, en el checkout DSH preparado `1685b5d97d63` (no en este worktree disperso). Con entorno vacío salvo PATH, HOME/TMPDIR temporales, CI y telemetría deshabilitada; Vitest sin caché y con un trabajador. Pasaron 3/3 controles de DSH: reemplazo offline, cambio de precedencia y recuperación de resultado desconocido. Pasaron 15/15 pruebas del fixture ADR-005 en este worktree. Pruebas con modelo real: 0.

### Ensayo opt-in en el Loader DSH

```sh
ALAIRA_TEST_CONTEXT_HANDOFF=1 pnpm run test:expected apps/cli/tests/profiles/headless/tests/alaira-handoff.expected.e2e.ts
```

Un proceso separado escribe y vacía un journal DSH de prueba que termina con una llamada sin resultado; sale deliberadamente con código 86 antes de limpiar el contexto. Otro proceso abre el mismo journal en el Loader headless. Ambas variantes usan el mismo caso y el mismo replay sin red: una restaura el historial; la otra también valida el hash del journal y agrega referencias opacas de relevo a la instrucción. Se verifica que DSH recupere el resultado desconocido sin volver a emitir la llamada registrada, que complete un turno nuevo y que solo la variante estructurada reciba el relevo. No hay un camino de producción nuevo, ni el relevo da permisos o repone cuotas. El presupuesto de prueba no controla ni mide inferencia. Este caso no compara compactación ni demuestra una mejora sobre el historial.

Verificación: 2/2 variantes pasaron en Linux x64, Node 24.22.3, con Vitest 4.1.12 y el checkout DSH preparado `1685b5d97d63` (solo se copiaron los archivos nuevos del ensayo, retirados después). El entorno no tenía claves, la telemetría estaba deshabilitada y los journals se generaron en directorios temporales. Corridas con un modelo real: 0.

### Aceptación reproducible y comparación pendiente

El [prerregistro ADR-005](005-prerregistro.md) separa la aceptación local sin clave de una futura comparación con modelo real. La aceptación no activa el relevo en producción.
