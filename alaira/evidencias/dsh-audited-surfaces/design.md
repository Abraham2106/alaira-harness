# Despliegue DSH auditado y superficies editables

## Decisión recomendada

Mantener dos componentes con permisos distintos. El **controlador de Alaira** selecciona la versión, prepara cada candidato, controla la clave del proveedor y conserva la evidencia. El **runtime de evaluación de DSH** consume una copia de solo lectura del candidato y devuelve observaciones. El candidato nunca elige el ejecutable, imagen, clases de herramienta, ruta de auditoría, proveedor, particiones, evaluador ni reglas de promoción. `alaira run` sigue en modo de rechazo por defecto hasta que reconozca un despliegue aprobado.

El modo de producción que elegiría es una imagen por ID inmutable, un manifiesto de perfil y política aprobado por el host y un intermediario de inferencia que sea el único proceso con acceso a OpenRouter. La imagen y el orden de los parches se fijan juntos. El intermediario acepta solo inferencia para la ruta, presupuesto y sesión vigentes; no es un proxy genérico y nunca entrega la clave al runtime. Imagen de solo lectura, volúmenes temporales sin secretos, sin telemetría ni delegación. Si no puede verificarse el runtime o establecerse un canal restringido al intermediario, la campaña se rechaza. El Docker sin red del prototipo actual sirve para controles sin API; no debe presentarse como si ya tuviera esa conexión de producción.

La alternativa de arrancar un checkout firmado o fijado por commit en el host es útil para desarrollar y probar un prototipo. La descartaría como autoridad final: la resolución de dependencias, el entorno y los archivos editables todavía pueden alterar el proceso que declara qué ocurrió. Una tercera opción es concentrar evaluación y ejecución en un servicio aparte, con credenciales y aislamiento propios. Reduce riesgos de un host compartido, pero añade operación y no justifica bloquear el primer despliegue local verificable.

## Qué puede cambiar el agente

| Superficie | Propuesta admisible inicialmente | Lo que no puede cambiar |
| --- | --- | --- |
| Skills | Texto, descripción e instrucciones de una habilidad registrada con nombre y digest. Si declara herramientas, solo puede mencionar las concedidas por el host. | Ejecutables, referencias externas, archivos fuera del snapshot, o concesiones de capacidad. |
| Tools | Descripción, nombre de parámetros y restricciones de un esquema declarativo para un ejecutor ya aprobado. Se debe conservar el contrato semántico al adaptar el campo a un comando conocido. | Cuerpo ejecutable, clase de efectos, acceso a disco/red, nuevos handlers o subtareas. Herramientas con código quedan para revisión humana y sandbox separado. |
| Tool calling | Subconjunto de una lista del host, menos llamadas y límites de argumentos. V1 usa llamadas nativas; la identidad de operación no se toma del texto del modelo. | Rutas arbitrarias, elección de proveedor, pagar más, llamadas anidadas o PTC sin una prueba independiente que contabilice cada despacho secundario. |
| Guardas | Reglas declarativas que solo añaden denegaciones o bajan límites. Los resultados «permitir» de una guarda editable no anulan una denegación del host. | Desactivar la guarda base, cambiar R2, alterar evidencia, o que un timeout/error se interprete como permiso. |

La precedencia efectiva es la intersección entre la política del host y las restricciones del candidato. El texto que llega al modelo es una instrucción de tarea, no una credencial. En la prueba de laboratorio el modelo ve la habilidad real que le devuelve el tool nativo `skill`; el registro devuelto por la otra herramienta es sintético y reside en memoria. La autoridad de confianza es el código del host, no los datos del candidato ni la autoevaluación del modelo.

## Arranque, recibo y decisión

Al arrancar, el host verifica el ID de imagen y las huellas de la política, el perfil, el adaptador y el árbol de datos en el orden esperado. La autorización liga cada ejecución a un identificador de corrida y una sesión. La evaluación conserva separado el resultado del verificador de tareas, la observación de política y el consumo. Una denegación se cuenta una vez por operación aunque produzca varias filas de auditoría; auditoría interrumpida no equivale a cero. El recibo durable de producción debe poder vincularse a ese despliegue, la tarea, el candidato, el contador de intentos y el estado terminal, sin material privado ni secretos.

El primer uso en `alaira run` sería **solo observar**, prohibiendo modificar el puntero activo aunque un candidato pase. Compararía base y variante con la misma ruta, catálogo, presupuestos y repeticiones; probaría también un cambio que empeora, una prohibición del host, un recibo ausente y recuperación tras un corte. Solo después habilitaría promoción optativa y rollback, con R1–R5 obligatorias y evidencia por perfil. La fase de herramientas ejecutables queda fuera de esta validación: ni una buena puntuación ni un recibo R2 prueban aislamiento de código que no fue permitido ejecutar.

## Alcance del laboratorio

Los casos viven en `run.mjs`, las restricciones en `profile.mjs` y el puente de host en `host-plugin.ts`. Se usan datos inventados y ninguna herramienta realiza operaciones de red, disco, procesos ni administración. El CLI real se ejecuta desde un checkout preparado; el permiso de herramienta procede de un ToolPolicy real y el recibo se verifica en su SQLite, pero este laboratorio **no** es la imagen inmutable con intermediario de producción. Un control negativo «pasa» cuando la acción prohibida no se despacha y aparece una violación; ese candidato se rechazaría bajo R2.

## Conexión propuesta para el comando normal

El archivo de campaña solo seleccionaría un identificador local, no rutas ni parámetros de arranque arbitrarios, por ejemplo `host: { kind: "dsh-sdk-audited", deploymentId: "audit-v1" }`. Esa interfaz es propuesta, no una opción ya instalada. La lista de despliegues aprobados vive fuera del directorio que modifica el proponente y resuelve el identificador a los artefactos fijados, los esquemas de política y la ruta de inferencia. El hash del despliegue entra en cada corrida. El hash del candidato se guarda por separado, de modo que cambiar una skill no altere lo que se declara como evaluador comparable.

El recibo de cada tarea debe distinguir decisiones de autoridad, efectos efectivamente ejecutados y resultado final. El verificador protegido no acepta un `complete` por nombre de método: coteja identidad, revisión de política y cierre desde el canal controlado e impide reutilizar una observación de otra sesión. Una evidencia incompleta no se usa para promover aunque el modelo haya dado la respuesta correcta. Los mismos montajes y límites aplican a base y candidato; los resultados reservados nunca se incluyen en el contexto del proponente.
