# Remote Control de producción y adaptación a Alaira

Investigación web y revisión estática del código local, realizadas el 2 de noviembre de 2026. Este documento distingue comportamiento publicado, comportamiento observado en el repositorio y diseño propuesto. No se han desplegado servicios ni ejecutado pruebas de fallos o de conexión desde un teléfono.

**1. Qué se puede afirmar de Claude Code**

Anthropic documenta un proceso local que registra Remote Control, consulta trabajo por HTTPS saliente y sincroniza con clientes web o móviles a través de su API. Usa credenciales breves con propósitos separados. La ejecución y el acceso a archivos permanecen en la computadora; la transcripción, incluidas respuestas y actividad de herramientas, también se guarda en Anthropic mientras está conectado. [Remote Control oficial](https://code.claude.com/docs/en/remote-control).

La política de retención depende del tipo de cuenta y de sus preferencias. El almacenamiento de transcripciones para sincronización es un flujo adicional al procesamiento de inferencia; no equivale a subir automáticamente un clon completo del repositorio. [Uso de datos](https://code.claude.com/docs/en/data-usage).

Las fuentes consultadas no publican el esquema interno de su base de datos, su broker, la implementación exacta de confirmaciones, la topología de replicación ni el pipeline interno de despliegue de Remote Control. No hay evidencia suficiente para atribuirle PostgreSQL, Kafka, WebSockets concretos o garantías de ejecución exactamente una vez. Lo siguiente describe mecanismos públicos de otros sistemas y una adaptación razonada a Alaira.

**2. Ejemplos públicos que muestran cómo se hace**

OpenCode publica un servidor HTTP con clientes separados. Tiene un endpoint que espera una respuesta y otro, `prompt_async`, que responde sin esperar; ofrece eventos mediante SSE. Esto permite observar una separación real entre admitir una instrucción y seguir su ejecución. No prueba que su endpoint asíncrono tenga una confirmación durable. [API de OpenCode](https://opencode.ai/docs/server/).

VS Code Remote Tunnels usa un servicio de túneles para alcanzar la máquina y establece SSH sobre ese túnel para cifrar la comunicación de extremo a extremo. El transporte de acceso y el programa que ejecuta las operaciones son componentes distintos. [Arquitectura de Remote Tunnels](https://code.visualstudio.com/docs/remote/tunnels).

Cloudflare explica sus output gates: retiene mensajes salientes mientras una escritura de almacenamiento está pendiente y evita entregar una confirmación prematura si la escritura falla. Es un ejemplo concreto de vincular la respuesta de red a la persistencia. No implica atomicidad con efectos arbitrarios de servicios externos. [Explicación técnica de Cloudflare](https://blog.cloudflare.com/durable-objects-easy-fast-correct-choose-three/).

Estas referencias no obligan a adoptar sus infraestructuras. Para un usuario y una PC, el servidor existente de Alaira puede asumir las responsabilidades de sesión, almacenamiento y ejecución.

**3. Hay tres conversaciones diferentes**

| Conversación | Participantes | Qué se intercambia |
|---|---|---|
| Control remoto | Teléfono y servidor de Alaira | Instrucciones, estados, aprobaciones, historial y adjuntos |
| Inferencia | Harness y servidor del modelo | Mensajes, contexto, esquemas de herramientas y resultados |
| Ejecución de herramientas | Harness y herramienta local o remota | Argumentos y resultado de una operación concreta |

Pueden usar conexiones distintas y fallar de forma independiente. Una caída del teléfono no tiene por qué cortar una inferencia que sigue activa en la PC. Una caída del proveedor del modelo tampoco implica que una herramienta ya iniciada se haya detenido.

El modelo genera contenido y solicitudes estructuradas. El harness interpreta esas solicitudes, valida argumentos, aplica permisos y coordina su ejecución. La red transporta datos; no conoce el significado de terminar una tarea.

Para herramientas ejecutadas por el cliente, Anthropic documenta el ciclo: respuesta con `tool_use`, ejecución en la aplicación y nueva solicitud al modelo con `tool_result`. Las herramientas ejecutadas por el proveedor tienen su propio ciclo en el servidor del proveedor. [Ciclo de herramientas](https://platform.claude.com/docs/en/agents-and-tools/tool-use/how-tool-use-works).

**4. Recorrido propuesto de una instrucción de principio a fin**

Ejemplo: desde el teléfono pides ejecutar pruebas y revisar un fallo. Los nombres de estados de este apartado son una propuesta; no son endpoints actuales de Alaira.

1. El cliente conserva un identificador estable de instrucción y envía el contenido con la sesión destino.
2. Alaira autentica el dispositivo y comprueba acceso a esa sesión.
3. Valida tamaño, parámetros, adjuntos e identidad de la instrucción.
4. Registra de forma durable la instrucción y su identidad antes de prometer que está guardada.
5. Devuelve una confirmación de admisión y una referencia para consultar el progreso.
6. El agente toma la instrucción y registra el inicio del turno.
7. El harness prepara y envía una solicitud al modelo.
8. El modelo solicita una herramienta, con identificador y argumentos completos.
9. El harness registra la intención antes de ejecutar una operación con efectos.
10. El ejecutor local arranca el proceso y obtiene salida, código de terminación y errores.
11. El harness registra el resultado y lo incorpora a la siguiente solicitud al modelo.
12. El modelo produce otra llamada o una respuesta. El harness evalúa el motivo de parada.
13. Al terminar, el harness registra el estado terminal y asegura su persistencia.
14. El cliente recibe el evento final, o lo recupera posteriormente si perdió conexión.

El cliente puede recibir progreso entre esos pasos. Ver texto en pantalla no demuestra que el resultado final esté persistido.

Si el modelo produce argumentos por fragmentos, el ejecutor espera a contar con una llamada completa y válida. Si produce varias herramientas independientes, se pueden ejecutar en paralelo, manteniendo cada resultado asociado a su llamada. Una operación que depende del resultado de otra debe esperar ese resultado; el orden de llegada de paquetes no resuelve la dependencia.

En la API de Claude, la asociación se hace con `tool_use.id` y `tool_result.tool_use_id`. No se emparejan resultados por posición o por el texto que escribe el modelo. [Manejo de llamadas](https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls).

El retorno al modelo normalmente es otra petición de inferencia con el historial actualizado. La petición HTTP anterior puede haber terminado. No hay que imaginar una función del modelo esperando en la pila de llamadas de tu PC. Un harness o un servicio de agentes puede ocultar ese ciclo detrás de una API de mayor nivel.

**5. Qué demuestra cada confirmación**

| Señal | Qué permite concluir | Qué todavía falta |
|---|---|---|
| Se pudo escribir al socket | El programa entregó bytes al transporte | Procesamiento en el destino |
| Respuesta HTTP/RPC válida | El endpoint respondió a esa petición | Depende de lo que prometa ese endpoint |
| Instrucción guardada | Su identidad y contenido cruzaron una barrera de persistencia | Ejecutarla |
| Ejecución iniciada | El ejecutor admitió el trabajo | Resultado |
| Herramienta terminada | Hay resultado o error de una llamada | Que el agente complete el turno |
| Turno terminado | El runtime cerró ese turno con un motivo conocido | Que el cliente haya recibido el cierre |
| Resultado final durable | El estado terminal y su resultado están recuperables | Entrega al teléfono |
| Confirmación del cliente | Ese cliente aplicó o guardó hasta cierto evento | No demuestra que la persona lo haya leído |

Un HTTP `202 Accepted` significa que se aceptó una solicitud para procesamiento, no que se completó; el estándar contempla un recurso para seguir su estado. Un `200` en una API propia tampoco demuestra por sí solo que haya terminado la tarea: importa qué operación respondió. [RFC 9110, sección 15.3.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.3.3).

Los Ping/Pong de WebSocket detectan actividad de conexión, no éxito de una herramienta. TCP/WebSocket ofrecen transporte sobre una conexión; no proporcionan una transacción con la base de datos ni ejecución única de una operación. Esta distinción se deduce de separar el protocolo de transporte de la lógica de aplicación. [RFC 6455](https://www.rfc-editor.org/rfc/rfc6455).

Para Alaira conviene separar confirmación rápida de admisión de confirmación durable. Si solo se expone una, y se anuncia como guardada, la respuesta debe esperar la persistencia correspondiente. La misma regla aplica al estado final.

**6. Cómo se emparejan llamadas concurrentes**

| Identificador | Duración y propósito |
|---|---|
| `sessionId` | Conversación que recibe el trabajo |
| Identificador estable de instrucción | Una intención del usuario; se conserva al reintentar |
| ID del intento RPC | Una petición y su respuesta de transporte |
| Identidad de turno/paso | Agrupa la ejecución del agente y las solicitudes de inferencia |
| `toolCallId` | Una llamada concreta a herramienta y su resultado |
| `eventSeq` | Orden de eventos dentro de una sesión |
| `traceId` | Diagnóstico de una operación a través de componentes |

Al reintentar una instrucción después de perder una respuesta, cambia el intento de red, pero se conserva la identidad de la instrucción. Si se usa un identificador nuevo para cada reintento, el servidor puede interpretar dos instrucciones distintas.

JSON-RPC ilustra el mecanismo de correlación: la respuesta conserva el `id` de la petición; una notificación no exige respuesta. Esto no convierte por sí solo una llamada en durable ni idempotente. El protocolo web actual del harness tiene sus propios envelopes, por lo que no debe describirse automáticamente como JSON-RPC 2.0. [Especificación JSON-RPC](https://www.jsonrpc.org/specification).

En Alaira, `createWebConnectionRpc()` genera un `rpcId`, hace un POST JSON, valida la respuesta y comprueba que el `rpcId` coincida. Separadamente, el prompt lleva `requestId`, que queda asociado al mensaje. [Implementación del cliente RPC](<${ALAIRA_ROOT}/deepseek-harness/packages/client/connection/src/client/rpc.ts:35>) y [admisión del prompt](<${ALAIRA_ROOT}/deepseek-harness/packages/api/session-controller/src/index.ts:462>).

No se debe identificar una respuesta por ser la siguiente que llegó. Dos operaciones pueden finalizar en un orden distinto al de envío. Los tiempos sirven para mostrar y medir, pero una secuencia asignada por la autoridad de la sesión es más útil para reconstruir su orden.

**7. Reintentos, duplicados y resultado desconocido**

Situación crítica: la herramienta modifica un archivo o llama a un servicio externo; el proceso cae antes de registrar su resultado. Después del reinicio, la intención existe y el resultado no. Eso no demuestra que la operación haya fallado.

La política propuesta depende de la operación:

| Operación | Recuperación |
|---|---|
| Lectura sin efectos | Puede reintentarse si sigue siendo pertinente; el valor podría haber cambiado |
| Escritura con clave idempotente soportada por el destino | Reintentar conservando la misma clave y consultar su estado |
| Modificación local verificable | Comprobar archivo, hash o estado esperado antes de decidir |
| Efecto externo sin idempotencia ni consulta fiable | Marcar resultado desconocido; no repetir automáticamente |
| Cancelación solicitada | Esperar confirmación del ejecutor; no prometer que deshizo efectos |

Temporal documenta actividades que pueden ejecutarse más de una vez y exige considerar idempotencia en sus efectos. Persistir el historial del workflow no vuelve atómica una llamada a un sistema externo. [Idempotencia y ejecución durable](https://temporal.io/blog/idempotency-and-durable-execution).

La garantía práctica propuesta es entrega con reintentos y procesamiento deduplicado dentro de un ámbito definido. No se promete entrega eventual si la PC nunca regresa, se elimina el historial o se pierde el almacenamiento.

La deduplicación necesita una admisión serializada o atómica: buscar una identidad y reservarla antes de empezar. La misma identidad con contenido distinto debe rechazarse. El resultado registrado debe poder devolverse a un reintento. Un simple `if` previo a varios `await` no constituye por sí solo una prueba de exclusión entre dos peticiones concurrentes.

En el código actual, `hasPromptRequest()` busca el identificador en la bandeja y en mensajes registrados. Es una base útil; esta revisión no certifica su comportamiento ante todos los reintentos simultáneos y cortes de proceso. [Comprobación actual](<${ALAIRA_ROOT}/deepseek-harness/packages/api/session-controller/src/commands.ts:588>).

**8. Qué datos viajan y dónde deberían vivir**

| Dato | Transporte propuesto | Almacenamiento |
|---|---|---|
| Instrucción del usuario | JSON autenticado sobre HTTPS | Registro local de sesión/admisión |
| Eventos duraderos | Stream autenticado con secuencia | Log local; cliente conserva su cursor |
| Tokens parciales y presencia | Stream de progreso | Memoria; recuperación mediante estado actual |
| Argumentos y resultados de herramientas | Eventos y contexto del modelo | Log de sesión, con límites y tratamiento de secretos |
| Archivos adjuntos | Subida binaria autenticada | Almacén local; mensajes guardan referencias |
| Credenciales del proveedor | Solo hacia el proveedor que las necesita | Almacén de credenciales en la PC |
| Identidades de dispositivos | Alta, autenticación y revocación | Almacenamiento de identidad separado de la conversación |
| Trazas operativas | IDs, estados y duraciones | Logs locales o colector elegido explícitamente |

Un relay de transporte puede limitarse a autenticación, presencia y reenvío. Si acepta instrucciones mientras la PC está apagada, necesita una cola durable y una política de expiración, almacenamiento y cifrado: ya no es un intermediario sin estado. Si solo conserva el estado de conexión, debe rechazar una instrucción o informar que aún no llegó a la PC.

Una confirmación del relay y una confirmación del ejecutor son distintas. Si se opta por cola remota, la interfaz debería poder mostrar: guardado en relay, entregado a PC y terminado en PC.

TLS protege cada tramo. Si el relay termina TLS y procesa JSON, puede leerlo. El cifrado de extremo a extremo exige claves en los dispositivos y un relay que reenvíe contenido cifrado; también exige resolver emparejamiento, revocación y recuperación de claves. Para el primer uso personal, una conexión privada al servidor existente reduce esas responsabilidades.

Aunque los archivos estén en tu PC, los fragmentos incluidos en la solicitud de inferencia se envían al proveedor si el modelo es remoto. Con inferencia local, ese intercambio puede permanecer en la misma máquina. El acceso remoto y la ubicación del modelo son decisiones independientes.

En Alaira, la composición base usa logs JSONL de sesión con compresión Zstandard predeterminada y un backend JSON para otros dominios de almacenamiento y cachés. Los adjuntos se guardan aparte y se referencian desde los mensajes. Compresión y checksums no equivalen a cifrado. No hay motivo demostrado para sustituir esto por una base nueva solo para habilitar Remote Control. [Composición base](<${ALAIRA_ROOT}/deepseek-harness/packages/bundle/base/cordis.patch.yml:138>) y [persistencia JSONL](<${ALAIRA_ROOT}/deepseek-harness/packages/session/session-persistence-jsonl/README.md>).

**9. Persistencia antes de confirmar y de publicar**

El problema habitual es escribir estado y emitir un evento como dos operaciones independientes. Puede quedar estado guardado sin notificación, o una notificación de algo que nunca se guardó.

AWS documenta el patrón transactional outbox: guardar el cambio y el evento pendiente en la misma transacción, y publicar después con consumidores idempotentes. [Transactional outbox](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

Para Alaira no es obligatorio crear una outbox adicional: su log durable puede ser la fuente desde la que se recuperen eventos pendientes. Lo esencial es que un evento confirmado como durable sea recuperable aunque el socket falle justo después. La vista del teléfono se deriva del registro, no de una emisión irrepetible en memoria.

Si se construyera un harness desde cero, SQLite podría guardar instrucciones, estados y eventos en transacciones locales. La durabilidad depende de su configuración y del almacenamiento: SQLite distingue, por ejemplo, sincronización FULL y NORMAL en WAL. No basta con decir que se usa una base de datos. [WAL de SQLite](https://www.sqlite.org/wal.html).

El código de Alaira ya tiene un punto explícito de persistencia, `sessions.flush()`, y la implementación JSONL sincroniza escrituras con `handle.sync()`. La política de checkpoints espera persistencia antes de llamar al modelo, antes de una herramienta de nivel superior y antes del siguiente paso. [Checkpoints](<${ALAIRA_ROOT}/deepseek-harness/packages/session/session-checkpoint-policy/src/index.ts:65>) y [escritura de disco](<${ALAIRA_ROOT}/deepseek-harness/packages/session/session-persistence-jsonl/src/index.ts:1400>).

La ruta de prompt devuelve aceptación después de introducir el mensaje en la bandeja; no espera explícitamente un `flush()` en esa función. Por ello, no certifico que `{ accepted: true }` prometa supervivencia a un crash inmediatamente posterior. La revisión debe seguir el checkpoint efectivo y probar ese instante. También hay que verificar que el cierre final mostrado como durable haya cruzado su barrera de persistencia.

Ante una herramienta interrumpida con resultado ausente, Alaira ya genera `TOOL_OUTCOME_UNKNOWN`; no presenta automáticamente el efecto como fallido. [Recuperación de llamadas](<${ALAIRA_ROOT}/deepseek-harness/packages/core/session/src/repair.ts:156>).

**10. Sincronización y reconexión**

Propuesta: una sola autoridad local asigna secuencias por sesión. Los clientes conservan la última secuencia aplicada. Cuando reconectan, solicitan el estado actual y los cambios posteriores al cursor. Duplicados se descartan; huecos desencadenan reparación desde el log. Si el cursor ya no existe por retención o migración, se devuelve un snapshot nuevo con su secuencia base.

El servidor debe cerrar la carrera entre obtener el snapshot y escuchar eventos: registrar primero la observación, capturar una base consistente y entregar los cambios posteriores al corte, descartando los ya representados. Leer primero y suscribirse después deja una ventana de pérdida.

El harness ya registra listeners antes de abrir la fuente histórica y entrega un snapshot con cursor. El cliente comprueba continuidad de eventos y revisiones del stream. [Apertura de seguimiento](<${ALAIRA_ROOT}/deepseek-harness/packages/api/session-controller/src/history.ts:120>) y [adaptador del cliente](<${ALAIRA_ROOT}/deepseek-harness/packages/api/session-controller/src/client/transport.ts:172>).

Deben distinguirse la secuencia lógica observada y la secuencia confirmada en disco. Si se quieren confirmaciones duraderas al teléfono, haría falta exponer esa distinción o retrasar la confirmación correspondiente. Un campo como `persistedThroughSeq` sería una posibilidad de diseño, no un campo que se haya encontrado en la API actual.

Los tokens parciales no necesitan almacenarse individualmente para ofrecer recuperación correcta. Se puede reconstruir el mensaje asentado y, mientras haya un intento activo, enviar su snapshot parcial. Reconectar no debe reejecutar herramientas para reconstruir la pantalla.

Un cliente lento necesita buffers acotados y recuperación desde el registro; acumular todo indefinidamente consume memoria. Los keepalive sirven para detectar desconexión. El backoff con jitter evita reconexiones simultáneas agresivas. Estas piezas no sustituyen el cursor ni la persistencia.

Para una sola PC basta un escritor de sesión. Si hubiera dos ejecutores con failover, harían falta propiedad exclusiva y una generación que impida al ejecutor antiguo seguir confirmando trabajo. El orden de red por sí solo no resuelve dos escritores.

**11. Adjuntos, permisos y ciclo de vida**

El archivo se sube primero, obtiene una referencia y se enlaza con el mensaje solo tras una admisión válida. La autorización comprueba sesión y propietario. Se necesitan cuotas, límites de tamaño, limpieza de temporales y tratamiento de cargas incompletas. Que el cliente haya enviado el último byte no demuestra que el servidor haya terminado de verificar y guardar el archivo.

Alaira ya cuenta con subida autenticada en streaming y recibos preparados para incorporar adjuntos a un prompt. La vida útil de los recibos y la recuperación de una carga al reiniciar requieren pruebas específicas antes de prometer reanudación durable de subidas. [Subida de archivos](<${ALAIRA_ROOT}/deepseek-harness/packages/client/file-upload/README.md>).

Para uso personal mantendría acceso de red privado, autenticación propia del harness, credenciales del modelo en la PC y revocación por dispositivo. Los permisos se verifican al ejecutar, no solo al mostrar un botón. Si una aprobación expira o cambia, una respuesta antigua no debe autorizar una llamada nueva.

Desconectar un cliente, cancelar un stream de observación, cancelar una petición de admisión y detener al agente son acciones distintas. Una cancelación recibida no garantiza que un proceso haya terminado ni que sus efectos se hayan revertido. El cierre del turno debe registrar el motivo: completado, cancelado, fallido, bloqueado o resultado desconocido cuando corresponda.

La implementación actual autentica con token de arranque y cookie firmada; no ofrece revocación individual de cookies de navegador. Reiniciar el proceso no equivale a rotar el secreto persistente que firma las cookies. Esto importa al diseñar un botón para retirar acceso a un teléfono. [Autenticación y límites actuales](<${ALAIRA_ROOT}/deepseek-harness/packages/client/connection/README.md>).

**12. Qué hace CI/CD y qué no hace**

CI/CD prueba, construye y distribuye versiones. No enruta las llamadas de una sesión activa. El runtime atiende esas llamadas. Los despliegues pueden interrumpir el runtime o cambiar su protocolo; por eso deben probarse junto con recuperación y compatibilidad.

Un ejemplo público concreto: code-server construye un paquete, lo entrega como artefacto a pruebas e2e y ejecuta pruebas tanto directas como detrás de Caddy. Su publicación descarga paquetes de una release para distribuirlos. Es evidencia visible de probar el programa empaquetado y de separar construcción y publicación. [Build y pruebas](https://github.com/coder/code-server/blob/main/.github/workflows/build.yaml) y [publicación](https://github.com/coder/code-server/blob/main/.github/workflows/publish.yaml).

Para Alaira propongo este recorrido:

1. **Cambio revisable:** contrato de mensajes, versiones y migraciones documentados.
2. **CI de protocolo:** autenticación, correlación, validación, concurrencia, reintentos y continuidad.
3. **CI con fallos:** cortes en puntos de persistencia, herramienta y confirmación; reinicio y reconciliación.
4. **Build único:** runtime, frontend y manifiesto de compatibilidad del mismo commit, con lockfile respetado.
5. **Prueba del artefacto:** instalar en un directorio limpio con datos sintéticos y dos clientes.
6. **Staging aislado:** proceso, puerto y home propios; nunca usar el historial personal para las pruebas.
7. **Distribución verificada:** hash y autenticidad verificables; firma según el canal de distribución y, cuando proceda, atestación del build.
8. **Actualización local controlada:** impedir nuevas admisiones, terminar o detener explícitamente el trabajo, hacer checkpoint, sustituir binarios y reconectar.
9. **Smoke posterior:** inicio de sesión, lectura de historial, instrucción de prueba, cierre y reconexión.
10. **Recuperación de versión:** revertir binarios solo si siguen siendo compatibles con los datos; una migración puede impedir rollback directo.

El repositorio ya tiene CI estático, cobertura, snapshots, artefactos y trabajos Windows. También contiene workflows separados de empaquetado Windows y publicación Desktop. Su presencia no demuestra que estén activos, tengan credenciales o distribuyan el instalador local de Alaira. [CI local](<${ALAIRA_ROOT}/deepseek-harness/.github/workflows/ci.yml>), [paquete Windows](<${ALAIRA_ROOT}/deepseek-harness/.github/workflows/windows-package.yml>) y [publicación Desktop](<${ALAIRA_ROOT}/deepseek-harness/.github/workflows/desktop-publish.yml>).

GitHub documenta credenciales temporales mediante OIDC para desplegar en proveedores compatibles y atestaciones para verificar el origen de artefactos. Ninguno de esos mecanismos demuestra que una función esté libre de errores; la verificación funcional es otra responsabilidad. [OIDC](https://docs.github.com/en/actions/concepts/security/openid-connect) y [atestaciones](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations).

Las claves personales del modelo, cookies y conversaciones reales no deben convertirse en artefactos de CI. Las credenciales de despliegue y la identidad del usuario del harness cumplen funciones distintas. Para pruebas de transporte usaría ejecutores y modelos simulados; las pruebas de calidad del modelo se evalúan aparte porque su salida no es una prueba determinista de entrega.

**13. Actualizar un servicio con conexiones abiertas**

Para el uso personal, una pausa explícita y un reinicio ordenado suelen ser suficientes. No hace falta un cluster. Si se busca disponibilidad continua de un relay, habría que dejar de admitir nuevas conexiones en la instancia antigua, conservar estado durable, desplegar una compatible y permitir que clientes y PC reconecten desde sus cursores.

No se debe presuponer que los datos de sockets o de memoria sobreviven a un despliegue. Cloudflare documenta por separado actualizaciones y periodos de coexistencia de versiones de Workers y Durable Objects; esta es una razón concreta para mantener compatibilidad entre componentes durante un despliegue. [Actualizaciones de Durable Objects](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/).

Un handshake de versión debe permitir rechazar de forma clara un cliente incompatible. El versionado del protocolo de red, el formato del log, la estructura de almacenamiento y el paquete distribuido son distintos. Un frontend antiguo en un teléfono puede seguir abierto cuando se actualice la PC.

El proceso que ejecuta una herramienta tampoco debe morir por accidente al reemplazar el servidor de acceso. La primera versión personal puede posponer actualizaciones hasta que no haya trabajo activo. Si se permite actualizar con trabajos activos, hay que diseñar su propiedad y recuperación explícitamente.

**14. Pruebas que demostrarían las garantías**

| Fallo inyectado | Resultado esperado |
|---|---|
| Se pierde la respuesta de admisión | Reintentar con la misma identidad no crea una segunda instrucción |
| Dos clientes reintentan simultáneamente | Una admisión efectiva y un estado coherente |
| La PC cae tras confirmar almacenamiento | La instrucción vuelve a aparecer al reiniciar |
| Se pierde el evento final | Reconectar recupera el resultado registrado |
| Falla el disco antes del checkpoint | No se ejecuta el efecto que dependía de él |
| Efecto externo completado, resultado no registrado | Estado desconocido y reconciliación, sin repetición ciega |
| Cursor duplicado o con huecos | Descartar duplicado o reparar desde el log |
| Snapshot concurrente con eventos nuevos | Ningún evento se pierde entre ambos |
| Cancelación compite con finalización | Un estado terminal coherente; sin prometer rollback |
| Cliente se queda atrás | Memoria acotada y recuperación posterior |
| Dispositivo revocado reconecta | Acceso rechazado |
| Cliente viejo tras actualización | Compatibilidad comprobada o rechazo claro |
| Restauración desde backup | Historial y referencias a adjuntos utilizables |

Las pruebas deben cubrir tanto el proceso compilado como el proxy o túnel elegido. La revisión realizada no ejecutó esta matriz y no certifica que todos estos casos estén resueltos actualmente.

**15. Observabilidad para poder explicar una llamada**

Conservaría la relación entre instrucción, turno, solicitud al modelo, llamada a herramienta y eventos finales. Mediría tiempos de admisión, persistencia, ejecución y entrega por separado. También contaría duplicados, reconexiones, huecos reparados y resultados desconocidos.

OpenTelemetry ofrece propagación de contexto mediante identificadores de traza y spans. Eso permite conectar registros de distintos componentes; las trazas no sustituyen el registro durable que determina qué se ejecutó. [Propagación de contexto](https://opentelemetry.io/docs/concepts/context-propagation/).

Para un usuario basta inicialmente con logs estructurados locales y un inspector de estado. Los payloads completos y secretos no tienen que viajar al sistema de métricas. Los backups deben incluir de forma consistente sesiones, adjuntos y los datos necesarios para interpretarlos; una copia de binarios no es un backup de la sesión.

**16. Decisión propuesta para Alaira**

Conservar un único runtime local y conectar los clientes mediante una red privada o túnel autenticado. Reutilizar el controlador de sesión, RPC, streams, seguimiento por cursor, persistencia y checkpoints existentes. Antes de ampliar acceso, cerrar la definición de aceptación durable, finalización durable, deduplicación concurrente, revocación y comportamiento de actualización.

El primer entregable de implementación debería ser una prueba con dos clientes y fallos de proceso en puntos definidos. Una vez demostrada, se puede envolver en una opción de activación de Remote Control. Un relay propio se justifica si se quiere acceso sin VPN o admisión mientras la PC está desconectada; esas dos funciones añaden responsabilidades de identidad, colas y almacenamiento remoto.

La cantidad de componentes puede ser pequeña para uso personal. Las garantías de admisión, recuperación y resultado desconocido siguen siendo necesarias porque una sola persona también puede perder conexión, pulsar dos veces o reiniciar durante una operación.

**17. Ampliación solicitada: mejora continua del harness**

El usuario añadió que Alaira también debe poder mejorar su propio harness. La [adaptación de Self-Harness a Alaira](<${ALAIRA_ROOT}/propuestas/arquitectura-self-improving-alaira-2026-11-02.md>) define evidencia local, candidatos acotados por modelo, evaluación separada, activación versionada y reversión. Remote Control permite iniciar y observar esos experimentos; el runtime local conserva la ejecución y la autoridad sobre la revisión activa. Esta ampliación está documentada y todavía no está implementada.
