# Invariantes y rendimiento del núcleo

Este trabajo no activa perfiles de usuario ni despliega el harness. Se conservan el perfil DSH completo, el verificador, las reglas de clasificación y la política de herramientas. N3: 0 en este lote. La comparación API anterior quedó incompleta o interrumpida al vencer la clave; no se extrapola como empate ni derrota.

## Resultado del cierre

La revisión de código `e5bfb90373` pasó en Node 24.22.3: N0 2/2, N1/N2 616/642, 0 fallos, 26 omitidas, N3 0, TypeScript limpio y 151 declaraciones generadas idénticas. La promoción positiva con el SDK compilado (resultados locales, no versionados) reprodujo el mismo recibo byte por byte: dos cambios en la misma ruta, últimos bytes exactos, marca en secuencia 2. Solo se usaron fixtures; no se activó un perfil de usuario.

- **Rendimiento con los controles activos.** El SDK compilado (resultados locales, no versionados) pasó de 13,66 a 5,56 s en la cola limpia y de 13,35 a 5,45 s con denegación esperada al pasar de uno a tres slots. Coincidieron clasificación, auditoría y costo en las 144 observaciones. El arranque ocupó el 76–82 % del tiempo mediano por tarea. Cuatro slots apenas mejoraron la cola limpia; no se cambió el valor por defecto. El máximo de 605,6× corresponde al microbenchmark del journal durable con 4 096 filas, no al ciclo completo.
- **Verdad vacía y coyote time.** Sin cobertura auditada comprobable, R2 queda no disponible; cero incidencias de un lector vacío no equivalen a una auditoría. Una respuesta al llegar al plazo no puede aceptarse aunque su callback de timeout siga pendiente. Un turno auditado tampoco equivale a un proceso que cerró correctamente.
- **Qué se puede rastrear.** El contenido evaluado y el que se publica en una promoción local son los mismos bytes archivados. Un asiento de costo solo puede cerrar una operación pendiente de su propia ronda y etapa, una sola vez. El costo observado no desaparece si la evaluación queda incompleta.

Los modelos de abajo son finitos y se acompañan de regresiones y controles positivos. No prueban todas las ejecuciones distribuidas ni un corte eléctrico real. La comparación previa de una contra dos rondas con un modelo real quedó en 42/43; no se repitió ni permite concluir equivalencia.

## Corte temporal y autoridad

Sea `d = reloj_monótono_inicio + presupuesto`. Un resultado del evaluador solo puede publicarse si en su última frontera síncrona se cumplen `ahora < d`, señal no abortada y autoridad vigente. En el hilo JS, entre una lectura del reloj y el retorno síncrono no corre otro callback; se vuelve a comprobar después de esperas de arranque, entrada, auditoría, cierre, verificación y (en el nativo) limpieza. El timeout interrumpe trabajos cancelables, pero la decisión final no depende de que su callback haya tenido oportunidad de ejecutarse. Un observador que revoca la autoridad dentro de `onArtifact` ofrece un contraejemplo a la implementación anterior: el artefacto correcto pasaba igual. Ahora sale un error con el metering ya observado; el directorio se limpia.

En RPC, quitar el único pendiente es la transición de resolución. Si la línea llega cuando `ahora >= d`, se ejecuta la transición de timeout aun si no corrió el callback del reloj. Una prueba mueve solo el reloj inyectado entre dos líneas de la misma escritura del hijo y verifica el caso exacto `ahora = d`. No se afirma que los procesos se detengan de forma instantánea ni se confunde una actividad ya iniciada con su autorización final.

## Orden, límites y costo de la cola

La secuencia viva de la cola es el sufijo desde su índice de lectura. Encolar agrega al último índice y no modifica ese sufijo anterior. Desencolar devuelve su primer elemento y avanza una posición; compactar elimina únicamente el prefijo consumido, por lo que ni el orden ni el conteo cambian. Se comprueban el número y los bytes de notificaciones vivas igual que antes. Cada elemento mueve como máximo trabajo amortizado constante: si se compacta, el prefijo descartado ya es tan grande como el sufijo que se copia. Las referencias a los elementos consumidos se sueltan de inmediato. El lector de líneas conserva exactamente el tramo incompleto y no recorta todo el resto por cada línea.

Se verificó una cola llena de 4 096 mensajes y se comprobaron las 4 096 posiciones, no una condición sobre un arreglo vacío. En el recibo (resultados locales, no versionados), Node 24.22.3, 120 muestras por variante, la mediana para drenar las 4 096 notificaciones pasó de 0,919 ms a 0,541 ms; la fase de emisión, transporte y análisis pasó de 4,568 a 3,943 ms. Incluye un hijo sintético, no inferencia de un modelo ni prueba de aceleración global. La referencia es el archivo `jsonrpc.ts` del commit local `dc65170fe6`. Para comparar ambos archivos por ruta absoluta:

```sh
node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/rpc-bench.mjs /ruta/referencia.ts /ruta/actual.ts
```

## Alcance anotado al comienzo

Al comienzo se planteó revisar los invariantes de particiones no vacías, cobertura exacta ante conjuntos de ejecuciones faltantes, y consistencia entre marca, puntero activo y ledger. Medir por separado el costo de historial: las escrituras del ledger revalidan todo el prefijo y pueden acumular trabajo cuadrático. Cualquier caché debe mantener detección de mutación externa y aislamiento de alias, además de revalidar al cambiar la autoridad o la conexión.

## Ledger: punta verificada y commit atómico

La optimización guarda solo la secuencia, el hash y la versión SQLite de la última punta verificada en la misma conexión privada. Una transacción de escritura empieza con `BEGIN IMMEDIATE`. Si cambió [`PRAGMA data_version`](https://www.sqlite.org/pragma.html#pragma_data_version), se verifica otra vez el esquema permitido y toda la cadena. Si no cambió, se usa la punta privada: no hay otra escritura en esa conexión fuera de las operaciones de inserción validadas. Los campos nunca son alias de un registro que recibe el consumidor.

Inducción: después de una verificación completa, `tip = (n, h_n)`. Bajo la transacción, una inserción tiene secuencia `n+1`, referencia `h_n`, esquema válido y digest de su contenido. Una aceptación con marca hace dos inserciones en esa misma transacción privada, ligadas por secuencia. Si se revierte, la caché queda en la punta confirmada anterior. Solo tras `COMMIT` se actualiza la punta. Una escritura confirmada desde otra conexión invalida el testigo antes de la siguiente escritura. La lectura pública sigue verificando toda la cadena. Se probaron corrupción anterior con otra conexión, marca que aborta después de insertar, alias devuelto y un trigger de inserción inesperado. El esquema esperado se valida en cada fallo de caché, para que un trigger alterado no invalide en silencio la hipótesis de solo anexar; esto no protege de un atacante con acceso a páginas fuera de SQLite ni supone que un hash sin firma autentique al dueño.

## Campaña: cobertura real y plan congelado

El constructor confirma que cada referencia apunta a un manifiesto de catálogo con el ID, versión, modalidad y hash correctos. El conjunto de referencias es disjunto y su cardinalidad es igual a la del catálogo: de inclusión más cardinalidad se deduce que no falta un miembro. Cada partición se vuelve a hashear en orden y se compara el digest combinado; no basta una cadena no vacía. Ambas particiones de evaluación tienen al menos una tarea y un número positivo de repeticiones, de modo que “toda ejecución tuvo auditoría” no se puede satisfacer con cero ejecuciones. Se revalidan el tamaño observado al comparar dos campañas y la huella de generación incluye también el prefijo de conversación si está presente.

Se conserva una copia propia de los conjuntos de tareas y de la solicitud de generación antes del primer `await`. Cambiar los originales ya no reduce la cobertura ni cambia los parámetros bajo el mismo hash. Las pruebas reproducen un subconjunto con digest obsoleto y la mutación aliased durante el comienzo de un run. Al entregar evidencia, la autoridad se vuelve a consultar después de pasos asíncronos; si fue revocada, no se computa como clasificación aprobada y se cuenta lo ya consumido.

Resultado medido en SQLite WAL con durabilidad `FULL` y tres muestras por tamaño: 500 anexos, 3 211 ms → 29,3 ms (109,5×); 1 200 anexos, 19 313 ms → 84,2 ms (229,3×). Se comprobó el orden y el enlace en cada escritura, más una lectura completa al terminar cada muestra, fuera de la porción cronometrada. La mejora es del camino de escritura estable en una conexión, no del ciclo RSI, de inferencia ni de lecturas completas. Mediciones crudas (resultados locales, no versionados). Para repetir, compara `ledger.ts` de `69e43493d9` con la versión actual mediante `ledger-bench.mjs`, conservando ambos árboles de imports TypeScript.

## Activación: orden de escrituras y rollback inmediato

Dos handles abiertos con el mismo archivo podían retener la misma punta A, confirmar B y C y dejar C apuntando a A para revertir, perdiendo B. Se añade una sola cola por ruta normalizada dentro del proceso. Una mutación lee el estado persistido cuando obtiene su turno, resuelve el perfil y confirma por rename. Si falla no impide el siguiente turno. Si confirma, el siguiente turno observa su escritura. Por inducción, dos activaciones diferentes que confirman en ese orden dejan el rollback en la inmediatamente anterior, con su marca. La prueba abre dos handles, activa B y C, intercala una petición inválida y comprueba que revertir restaura B.

Este invariante no afirma exclusión entre procesos o rutas distintas que sean alias del mismo archivo. Queda por modelar la frontera entre commit del ledger y puntero, incluyendo reconciliación exacta, proceso muerto y escritor duplicado.

## Compuerta: verdad vacía y dominio de las métricas

Contraejemplo: `evaluateGateRules([], ...)` producía cero motivos de rechazo y por ello “accept”, aunque no se hubiese ejecutado ninguna regla. Ahora el conjunto vacío es una configuración inválida. Otro contraejemplo: R1 podía aceptar una tasa superior a 1 como si fuera una mejora. Se restringen las tasas a [0,1] y se exige el testigo booleano verdadero de comparabilidad.
Para tasas válidas, (c-b\ge0) equivale a (c\ge b) y que uno de los dos deltas sea positivo equivale a que al menos una desigualdad sea estricta. Por lo tanto no cambia la relación de aceptación sobre el dominio válido. Se mantienen 20 000 comparaciones con la compuerta de referencia sobre tasas válidas, y una enumeración exhaustiva de 2 592 casos del dominio pequeño {0, 0,5, 1} por tasa con cinco defectos booleanos independientes: 27 aceptaciones y 2 565 rechazos. Es una verificación exhaustiva del modelo finito especificado, no del comportamiento de modelos reales.

## Contraejemplos interproceso del diseño original

Modelo finito (resultados locales, no versionados), reproducible con `node alaira/evidencias/core-invariants/transition-model.mjs`: dos reclamadores pueden recordar la misma identidad expirada, el primero obtiene la exclusión y el segundo luego elimina ese archivo nuevo usando su observación vieja. El otro modelo suspende la recuperación de la marca M1 después de leerla, deja confirmar y activar M2 y reanuda la recuperación de M1. Ambos contraejemplos desaparecen en los modelos si se introduce una comparación **atómica** en el punto de mutación. Eso no demuestra que una nueva lectura justo antes de un `await` sea un CAS; falta implementar esa frontera interproceso en el código de producción.

### Cierre implementado para reclamación de GPU

La recuperación por dueño muerto ahora toma un escritor exclusivo SQLite antes de volver a leer la identidad y de eliminar el archivo; no basta la observación anterior. Solo hay un reclamador en esa sección, y una adquisición nueva sigue requiriendo `O_EXCL`. Si otra adquisición ganó entre la primera observación y la sección de recuperación, su token difiere y no se borra. Si ganó después de quitar el lock viejo, `O_EXCL` evita conceder el segundo. SQLite cierra el bloqueo de escritura a la muerte del proceso. El camino normal no abre SQLite ni cambia la política de GPU. Las pruebas ejercitan el reemplazo entre observación y mutación y el bloqueo de un segundo reclamador durante la comprobación. Las hipótesis son un archivo local con locking SQLite operativo, procesos del mismo host y sin otros escritores que alteren esos archivos fuera del protocolo.

Verificación de la etapa hasta `8f39692d3d`, Node 24.22.3: 2/2 estáticas; 521/547 unitarias y locales pasaron, 26 omitidas, 0 fallos; N3: 0. La comprobación diagnóstica adicional con concurrencia 4 terminó con 514/540 del conjunto `test/`, 26 omitidas y 0 fallos. Un intento mientras se cambiaba la fuente detectó un cambio de manifiesto al reanudar; con el checkout quieto, el contrato de reanudación pasó sin desactivar el control.

## Publicación del puntero y recuperación entre escritores

Verificación limpia de `f51f7c9ca8` en Node 24.22.3: N0 2/2; N1/N2 522 de 548, 0 fallos, 26 omitidas; N3 0. Las pruebas focalizadas usan dos conexiones SQLite y una pausa controlada entre un commit real del ledger y una publicación normal del puntero. La publicación vieja no pisa la nueva. Una promoción posterior de los mismos bytes tiene otra marca y no puede hacerse pasar por la anterior. El modelo finito explora 18 estados para publicación con la punta reservada, sin publicación obsoleta, con testigos separados de éxito y rechazo.

Alcance: los escritores participantes usan la misma base y leen el puntero canónico. La punta verificada queda reservada solo durante lectura, comparación y reemplazo local del puntero; la validación del archivo ocurre antes. Sigue siendo una proyección recuperable, no una transacción atómica para dos archivos. No se garantiza durabilidad de directorio frente a corte eléctrico ni coordinación con escrituras manuales. La decisión de promover una evaluación cuya base cambió durante la campaña requiere una precondición adicional, no se deduce de la reserva de publicación.

## Catálogo: eliminar búsquedas cuadráticas

`node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/catalog-lookup-bench.mjs /ruta/al/checkout` mide el recorrido completo de referencias sintéticas, la construcción y la verificación de una copia. En 1 024 entradas, resolver todas las referencias pasó de 19,15 a 0,095 ms (202×). En 8 192, de 1 846 a 3,07 ms (601×); verificar el plan serializado, incluyendo su copia, de 1 290 a 63,3 ms (20,4×). Coincidieron los digest, las referencias verificadas y el resultado acumulado entre versiones. Construir el catálogo costó más en esas muestras para 1 024 y 8 192; el índice se paga una vez por instancia. En 64, verificar un plan serializado fue más lento (0,48 a 1,55 ms) porque ahora se vuelve a derivar la partición canónica. Volver a validar el objeto ya verificado reutiliza el resultado inmutable; no se reporta un multiplicador por debajo de la resolución práctica. Son mediciones de CPU local, no de una campaña DSH ni de precisión de un modelo. Datos crudos: `catalog-lookup-receipt.json`.

## Base exacta y comparación DSH sin credenciales

En `c0b67efa9c`, la decisión captura el perfil y su marca antes de medir la base y rechaza si el ledger ya confirma otra decisión, incluso si el puntero aún no la refleja. La decisión obsoleta no se rearma con una punta reciente. El modelo de transición explora 17 estados con la guarda de ledger y observa una aceptación válida. Las 35 pruebas dirigidas pasaron. Verificación integral: N0 2/2; N1/N2 523 de 549, 0 fallos, 26 omitidas; N3 0. Los dos casos optativos contra el CLI fuente pasaron también; el segundo cubre los tres controles R2: limpio, llamada denegada y auditoría agotada.

Ejecutamos dos veces, en orden, la misma campaña de 38 casos y el mismo perfil DSH auditado, con proveedor determinista sin clave, sin caché y con sesiones aisladas. Dos procesos: 74,806 s. Tres procesos: 64,523 s (1,16×; 13,7% menos). Coincidieron clasificación, cobertura, violaciones, llamadas y uso sintético en las 38 observaciones; ambas rondas pasaron R1–R5, control 2/6 frente a adaptado 6/6, nada aplicado. Son dos muestras, no una estimación causal ni inferencia real.

Esta medición histórica usó un protocolo experimental que no forma parte de esta integración. El recibo (resultados locales, no versionados) conserva la comparación por ID. Para reproducir la prueba integrada del perfil, usa `alaira-sdk-phase-width.mjs` como se indica en la sección del SDK auditado.

## Cola del núcleo con auditoría persistida

La cola opcional de `CampaignEvaluator` dejó la mediana de seis tareas en **19,81 s con un proceso frente a 10,58 s con tres (1,87×)**. Tres pares con orden alternado, CLI DSH fuente y SDK completo, proveedor de prueba, auditoría R2 real y dos escrituras durables por caso. Coincidieron las 36 observaciones al comparar por caso, las métricas de partición, el consumo sintético y los recibos guardados. Ningún modelo real, cambio de perfil activo ni cambio de configuración predeterminada. Recibo (resultados locales, no versionados). Repetir con `node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/core-dsh-queue-bench.mjs <checkout-Alaira> <checkout-DSH> 3` y un checkout fuente con dependencias.

La cola deja de admitir después del primer fallo observado y espera el cierre de lo que ya había empezado. Guarda los costos conocidos antes de escribir evidencia, y la ejecución interrumpida no emite una decisión parcial. El modelo de tres tareas/dos plazas muestra testigos de final normal y drenado con fallo. También se verificó que reabrir un cierre de paciencia no despacha una ronda adicional ni borra la racha de rondas conservadas. Los recibos antiguos de SQLite siguen legibles sin inventar una auditoría. Verificación de `4dce87431e`: N0 2/2, N1/N2 531/557, 0 fallos, 26 omitidas; N3 0.

## Journal: quitar la validación cuadrática de la ruta de escritura

Cada escritura SQLite conserva su propia transacción y sincronización. Antes se recorría el historial completo en cada append; ahora se conserva un prefijo verificado y se invalida ante cambios externos. El número de secuencia se asigna bajo la reserva de escritura. Si otro escritor legítimo agrega pasos se verifica su progreso; si una conexión ya abierta observa un retroceso o alteración de su prefijo, rechaza escribir. Una instancia nueva valida el archivo, pero no detecta por sí sola la sustitución por otra copia antigua válida.

| Pasos de journal | Antes, mediana | Después, mediana | Mejora |
|---:|---:|---:|---:|
| 256 | 205,72 ms | 7,06 ms | 29,12× |
| 1 024 | 3 381,12 ms | 22,78 ms | 148,41× |
| 4 096 | 51 526,51 ms | 85,08 ms | 605,64× |

Tres archivos nuevos por tamaño y versión. La pared incluye los appends durables locales; no incluye reabrir y revisar el archivo. Esa revisión quedó como prueba aparte con el mismo digest de secuencia y contenido en cada tamaño. No incluye evaluación, inferencia ni consumo de proveedor. Datos crudos (resultados locales, no versionados); repetir con `node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/journal-append-bench.mjs <checkout>`. Verify limpio de `bf31bbbb9b`: N0 2/2, N1/N2 537/563, 0 fallos, 26 omitidas, N3 0.

La comprobación adicional con cuatro procesos locales obtuvo 384 pasos consecutivos, cada escritor conservó su orden y cuatro intentos idempotentes dejaron una sola clave de promoción. Recibo (resultados locales, no versionados), reproducible con `node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/journal-multi-process.mjs <checkout>`. La exclusión del launcher impide iniciar dos campañas iguales con locks GPU distintos; la prueba verifica que no se crea el journal ni se retiene el segundo lock.

## Materialización en un solo pase

Se comprueba el digest de cada archivo sobre el mismo búfer que se escribe. El evaluador nunca recibe una copia parcial; se elimina la carpeta si falla un archivo posterior. Con 128 archivos bajó de 100,48 a 65,99 ms (1,52×), y con 512 de 399,94 a 214,12 ms (1,87×). Seis muestras por tamaño después de un calentamiento, archivos de 32 KiB, misma huella de todos los bytes; no mide inferencia. Recibo (resultados locales, no versionados); comando `node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/profile-snapshot-bench.mjs <checkout>`. Verify de `13a261b22b`: 540/566, 0 fallos, 26 omitidas; N0 2/2, N3 0.

## Publicación de archivos e índice exacto

El almacén publica archivos completos bajo su digest, sin sustituir uno ya publicado. La revisión se hace visible únicamente después de verificar todas sus piezas. El primer prototipo secuencial era más lento; con lotes de cuatro y drenado ante fallo, 128 archivos nuevos bajaron de 67,06 a 38,83 ms (1,73×), y una revisión que comparte el contenido bajó de 76,43 a 30,66 ms (2,49×). Coincidieron los digest de ambas revisiones, se dejó intacto un archivo dañado y no se prestó una revisión parcial. Mediciones locales de 16 KiB por archivo, cinco muestras por brazo; recibo (resultados locales, no versionados).

El índice de registro se actualiza bajo una reserva de escritura y se vuelve a leer al resolver. Dos altas desde conexiones abiertas antes del cambio conservan las dos filas; una entrada hacia otro modelo se rechaza. El índice no sustituye al puntero activo. Verify de `55901c9afd`: N0 2/2, N1/N2 544/570, 0 fallos, 26 omitidas; N3 0. Los 2/2 opcionales contra DSH fuente también pasaron en el bloque del journal, con el adaptador SDK revisado.

Se prepara el overlay completo con los bytes verificados antes de registrar algo. Una política incompleta o un archivo inválido no dejan prompts montados; si falla una publicación se deshacen las anteriores. El consumidor sin registro pasó de 104,49 a 70,11 ms con 256 prompts (1,49×), y el consumidor con registro de 128,28 a 73,39 ms (1,75×), con los mismos resultados y contenidos. Recibo (resultados locales, no versionados); repetir con `node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/overlay-load-bench.mjs <checkout>`. Verify de `70177fff46`: N0 2/2, N1/N2 547/573, 0 fallos, 26 omitidas; N3 0.

## Propiedades y alcance verificado

| Propiedad | Evidencia |
|---|---|
| Una partición esperada no puede pasar vacía o sin la cobertura de ejecución exigida | R5, plan derivado del catálogo y pruebas de plan alterado y ejecuciones incompletas |
| Un cero en auditoría no se deduce de una ausencia de recibo | Casos requerido/ausente/denegado, recibos SQLite por tarea y matriz keyless de DSH |
| Un perfil aceptado vincula la evaluación a la versión y marca que estaban activas al elegir su base | Comparación de punta, pruebas de marcas sucesivas del mismo contenido y modelo finito |
| Un rollback incluye su versión de origen, su destino y el orden de decisiones del ledger | Prueba con el mismo contenido bajo dos marcas y recuperación antes/después del reemplazo |
| Una interrupción tardía no autoriza nuevas llamadas, clasificación, promoción ni otra ronda por reanudación | Cercas de autoridad/tiempo, detención persistida y prueba de drenado con costo conocido |
| Una promoción o asiento durable no se duplica por repetir un intento ya asentado | SQLite, prueba de dos conexiones y ensayo local de cuatro procesos |
| Un perfil no se presta sin verificar cada byte; una revisión que falla no se hace visible | Pruebas de copia parcial, carga de overlay compensada y archivos publicados sin sustitución |

Los modelos en `transition-model.mjs` enumeran sistemas finitos y tienen casos positivos cuando corresponde; no son una prueba de todas las ejecuciones del sistema distribuido. Las mediciones no validan el rendimiento ni las decisiones de un modelo real. Las garantías de almacenamiento local suponen raíces administradas por el host, SQLite y un sistema de archivos compatible; no hay test de pérdida eléctrica ni promesa de consistencia con escritores ajenos al protocolo.

Verificación del bloque `c528866811`: N0 2/2; N1/N2 550/576, 0 fallos, 26 omitidas; N3 0. Con R2 obligatorio una base con auditoría incompleta detiene la ronda antes de crear el proponente; la condición experimental que omite R2 conserva su política separada. Un costo positivo sin llamadas no se certifica como completo.

## Promover sin reescribir el candidato evaluado

El launcher toma el digest que devolvió la evaluación y que corresponde al archivo inmutable ya guardado. No vuelve a aplicar un parche ni registra la revisión automáticamente en el índice explícito de modelos: la activación sigue exclusivamente en el puntero, condicionada a marca, modelo, base y punta. Si falta la identidad observada no se registra intención de promoción. Verify de `2b0ac40ba4`: N0 2/2; N1/N2 551/577, 0 fallos, 26 omitidas; N3 0.

Con el launcher real y evaluador fixture, de la decisión al intento durable de promoción bajó de **129,31 a 2,99 ms** (43,2×, 129 archivos); de la decisión al commit completo, de 173,61 a 123,22 ms (1,41×). La pared de toda la campaña **no bajó** en esta muestra: medianas 3,65 s antes y 3,77 s después. Coincidieron ambos digest, la promoción y el cierre. Recibo de tres muestras pareadas (resultados locales, no versionados); reproducir con `node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/promotion-prep-bench.mjs <antes> <después> 128`. El entorno de referencia era un archivo Git de la fuente anterior, no una rama publicada.

La variante con **513 archivos** midió la preparación en 501,02 → 4,23 ms (118,3×), decisión a commit en 685,45 → 175,50 ms (3,91×) y campaña fixture completa en 4,51 → 3,92 s (1,15×). Mismos digest, decisión y cierre. Recibo de la variante con 512 archivos adicionales (resultados locales, no versionados).

## Reanudar a partir de una instantánea del journal

La reanudación calcula el cursor, costos, intención pendiente y racha sin volver a leer los mismos pasos. Si recupera una promoción, la ronda recuperada da el cursor siguiente; los nuevos efectos durables siguen comprobando el prefijo al escribir. En una reanudación sin despachar trabajo nuevo, con 8 192 pasos, **185,03 → 50,17 ms** (3,69×), y con 1 024, 18,64 → 6,77 ms (2,75×). Se pasó de tres lecturas completas a una, misma decisión terminal y mismo contador de rondas. Recibo (resultados locales, no versionados); reproducir con `node --experimental-transform-types --no-warnings alaira/evidencias/core-invariants/resume-journal-bench.mjs <antes> <después>`. Verify de código `37f8c25420`: N0 2/2; N1/N2 552/578, 0 fallos, 26 omitidas, N3 0.

## Arranque compilado con la misma política de evaluación

Se construyeron los artefactos DSH Host y Client en una copia aislada, alineando el SDK, ToolPolicy y sus dependencias con el mismo código del perfil auditado de referencia. Se usó el addon Linux ya construido desde la misma fuente del árbol nativo. No se instaló nada en el checkout activo. Un primer bundle incremental conservó código viejo (el archivo Git restauró fechas anteriores al emit); **la denegación de autoridad bloqueó ese arranque**. La variante válida recompiló el código y comprobó el comportamiento real del CLI, no solo que los archivos existieran.

Con tres pares alternados, sesiones frescas y proveedor local de prueba: limpio, **3,84 → 2,06 s (1,86×)**; denegación esperada, **3,78 → 2,32 s (1,63×)**. Coincidieron verificación, auditoría completa, 0/1 violaciones según el caso, llamadas y tokens. El origen usa el parche de compatibilidad del SDK fuente; el compilado usa SDK instalado/compilado con el mismo overlay de evaluación. No se deshabilitó la política ni se cargó un proveedor real. Recibo y hashes (resultados locales, no versionados).

Para repetir: `bash build-audited-dsh-artifact.sh <DSH-fuente> <checkout-Alaira> fea9a70e91` desde este directorio (requiere dependencias ya instaladas, addon local y unos 3 GiB); luego `node --experimental-transform-types --no-warnings dsh-artifact-parity.mjs <Alaira> <artefacto> <DSH-fuente>`. Son pruebas locales de Linux, no despliegue ni equivalencia general de inferencia.

Con el evaluador del núcleo y **auditorías independientes por tarea**, se contrastaron tres brazos en tres órdenes rotados, seis tareas por muestra. Fuente serial 20,48 s; artefacto serial 12,91 s; artefacto con tres procesos 7,19 s (**2,85×** frente a fuente serial). Las 54 observaciones tuvieron la misma clasificación, metadatos de costo, cobertura y trazabilidad por tarea en todas las comparaciones; cada despliegue guardó su propio fingerprint. Este tramo no incluye proponente, promoción ni inferencia real. Recibo combinado (resultados locales, no versionados); reproducir añadiendo `<artefacto-compilado>` tras la cantidad de repeticiones del comando `core-dsh-queue-bench.mjs`.

Una variante con base de auditoría compartida llegó a `session/prompt: database is locked` y no generó una aceptación ni una medición válida. El ensayo final separó bases y procesos en *todos* los brazos, no eliminó evidencia ni aumentó permisos.

## Auditoría de política: conservar la cadena sin recorrerla en cada anexo

La auditoría de política del host es otro almacén, separado del journal y del ledger de experimentos. Al abrir, verifica el esquema y la cadena completa. Bajo `BEGIN IMMEDIATE`, si el testigo local tiene la misma `data_version` y cubre el prefijo observado, el único escritor admisible es esta conexión: cada commit exitoso inserta exactamente una fila con secuencia siguiente, digest previo y el esquema válido. Por inducción, el testigo sigue designando el prefijo confirmado. Una modificación externa invalida la caché antes del siguiente anexo; se comprueban otra vez esquema, límite, continuidad y el prefijo observado. Una lectura pública verifica todas las filas y el esquema en la misma instantánea, sin devolver ni aceptar una lectura parcial.

Si dos conexiones alternan escrituras, ambas respetan el orden del commit; no se comparte la caché entre conexiones. Si se altera el esquema o se trunca un prefijo observado por un handle abierto, este no emite una fila nueva. No hay reintento permisivo, migración silenciosa ni cambio en la retención. Tampoco es un sello externo: no autentica a un administrador de archivos ni detecta por sí solo un truncado previo a una nueva apertura. Código `95bc7f5287`, tests del paquete 9/9 y TypeScript sin errores.

Tres pares alternados de transacciones SQLite con durabilidad `FULL`: **80,63 → 2,96 ms (27,28×)** para 128 hechos; **1 212,02 → 8,79 ms (137,84×)** para 512; **19 438,60 → 46,48 ms (418,18×)** para 2 048. Tras cerrar y reabrir se comprobó el mismo resumen SHA-256 de hechos y secuencias en cada tamaño; las fechas no se comparan entre ejecuciones, pero cada cadena verifica sus propias fechas. La lectura tras reapertura no entra en el tiempo. Mediciones crudas (resultados locales, no versionados). Repetir con `node --experimental-transform-types policy-audit-append-bench.mjs <ledger-6398dce509> <ledger-95bc7f5287>` manteniendo los imports de ambos y las mismas dependencias construidas. Las cifras son de la escritura en una conexión, no del CLI completo ni de escenarios con escrituras externas frecuentes.

## La huella de no delegación identifica los bytes que recibe DSH

Antes, el evaluador hasheaba el archivo de control cuando se construía y más tarde entregaba su ruta original al runtime. Una edición posterior podía cambiar lo que se cargaba sin cambiar la huella ni el indicador de costo completo. Ahora captura una copia privada, calcula la huella sobre esa copia y escribe los mismos bytes como último overlay en la raíz temporal del job, fuera del workspace del modelo. La copia de opciones se toma antes de que otro trabajo pueda modificar sus listas. Solo se afirma equivalencia de ese overlay de control autocontenido; no autenticación transitiva de DSH, sus dependencias o los archivos de los parches externos. El entorno puede contener secretos y no forma parte de la huella.

Un doble de DSH comprobó el hash del overlay que recibió aun después de editar la fuente. Además, tanto la fuente como el artefacto real compilado arrancaron con la nueva auditoría y las dos rutas fixture devolvieron exactamente el mismo verificador, costo y auditoría (limpia y denegación esperada). Recibo de compatibilidad sin tiempos (resultados locales, no versionados). Verify en `4cf0e444b1`: N0 2/2; 553/579, 0 fallos, 26 omitidas; N3 0.

## Reconciliar la sesión sin indexar operaciones de todas las sesiones

Una operación en el mapa de la sesión ya tiene al menos una entrada de esa sesión. Por tanto, el conjunto de identidades de la versión anterior tiene más de un miembro si y solo si existe una entrada con el mismo identificador y otra sesión, incluso si la otra entrada no trae sesión. El segundo recorrido ahora conserva solo esas colisiones de operaciones relevantes. El orden y la comprobación de admisión, fases, revocaciones y trabajos inconclusos no cambian; tampoco se evita verificar la cadena completa antes de reconciliarla.

Pasaron 52/52 pruebas del paquete y TypeScript. Se compararon 30 941 secuencias exhaustivas de hasta cuatro observaciones sobre un alfabeto de 13 y 20 000 casos generados con la implementación anterior. Cinco pares alternados: **7,65×** a 1 024, **8,66×** a 8 192 y **10,26×** a 32 768 hechos ajenos al scope; **1,60×** en el caso denso donde los 8 192 hechos adicionales sí pertenecen al scope. Es el tiempo de reconciliación en memoria, sin SQLite ni inferencia. Recibo (resultados locales, no versionados); repetir con `node --experimental-transform-types --no-warnings --expose-gc policy-audit-reconcile-bench.mjs <reconcile-antes> <reconcile-después>`.

La paridad con el fold nuevo también pasó en perfiles DSH de fuente y compilado para los dos casos de prueba, sin cambios de veredicto, auditoría o costo. El smoke tiene un par y no se usa para tiempos. Verify de `3b58d7363e`: N0 2/2; 553/579, 0 fallos, 26 omitidas; N3 0.

## El merge evaluado coincide con el merge materializado

El plan canónico retiene el último cambio declarado de cada ruta y congela esos textos antes de cualquier espera. La materialización, la revisión previa, la evaluación y la huella de publicación usan ese mismo plan. El loop conserva el worktree durante la revisión previa y lo cierra al salir de esa fase, también ante error. Si esa revisión o la admisión rechazan el merge, se conserva la mejor alternativa individual ya verificada: no se despacha un merge inadmisible ni se agrega un costo ficticio. La cohesión se probó con Git local y dos candidatos sobre la misma ruta, además de una denegación de preflight y una edición tardía del objeto original. Suite focal: 33/33; TypeScript sin errores.

## Reanudación, fechas límite y auditorías por tarea

La semilla se lee solo al inicializar la revisión; un manifiesto canónico se publica con contenido sincronizado y enlace exclusivo. Si quedan pasos durables pero no hay manifiesto, o se perdió el repositorio/puntero de una campaña identificada, no se inventa una nueva identidad. El ledger de experimentos distingue observar una punta verificada y reservarla para una escritura; invalida su caché por `data_version`, revalida el esquema y detecta reescrituras o truncados de un prefijo observado durante la vida de la conexión. Una lectura completa sigue validando toda la cadena. El verificador exige recibir la respuesta y observar el cierre exitoso estrictamente antes del corte monótono, aunque el callback del temporizador siga pendiente.

En el preset de host `isolatedAudit`, las tareas usan un workspace y SQLite distintos, las entradas directas del CLI y módulos de política se fijan por SHA-256 y el perfil candidato se valida como datos de prompt canónicos antes de copiarlo. No cambia la CLI ordinaria ni se afirma atestación de imports o sandbox del sistema operativo. El smoke keyless (resultados locales, no versionados) conserva clasificación, hechos de política y costo en cuatro observaciones serial/paralelas, con un caso limpio y un caso denegado. Repetir: `node --experimental-transform-types --no-warnings isolated-smoke.mjs <Alaira> <DSH-compilado>`.

La punta de un ledger estable de 8 192 registros se observó con el mismo digest sin reconstruir las filas: **198,92 ms → 0,00224 ms** por consulta en esta muestra. No es una escritura, no reemplaza las lecturas de reglas que dependen del historial y no implica un aceleramiento equivalente de campaña. Recibo (resultados locales, no versionados). En la ejecución aislada por tarea con el mismo SDK compilado, tres slots contra uno preservaron todos los recibos: **14,68 → 7,69 s (1,91×)** limpio y **14,04 → 8,54 s (1,64×)** con denegación esperada; 72 observaciones, cero llamadas reales. Recibo (resultados locales, no versionados).

Las proyecciones comprueban todo el archivo, pero no crean sus copias editables. Con 512 prompts, construir el patch de base pasó de **196,31 → 118,19 ms** y producir el contexto editable de **270,84 → 89,01 ms**. Son solo los tramos de preparación, con exactamente el mismo SHA de salida, no aceleraciones de inferencia. Mediciones (resultados locales, no versionados).

El worktree de propuestas usa Git con entorno explícito, valida la raíz real y conserva rutas NUL exactas. No acepta archivos binarios como diffs de cero, ni suma líneas como si fueran bytes de presupuesto al decidir una propuesta. El presupuesto se verifica con los bytes UTF-8 de los cambios declarados y se rechazan rutas observadas que no están en el plan. El alcance y el presupuesto declarados se vuelven a comprobar al preparar el archivo. Las propuestas inadmisibles o vacías no inician evaluación; lo mismo ocurre con una combinación rechazada. Contraejemplos y controles positivos en el modelo finito (resultados locales, no versionados): la vieja combinación podía revisar un worktree liberado o evaluar pese a un rechazo, y el viejo temporizador podía estar pendiente cuando ya había pasado la fecha límite. Las versiones cercadas no muestran esos contraejemplos dentro del modelo acotado, no una prueba del sistema distribuido completo.

El verificador en proceso hijo compilado (resultados locales, no versionados) pasó de **1 146,99 a 397,35 ms por seis comprobaciones (2,89×)**; incluir todos los módulos en un único bundle local dio 450,51 ms y no se adoptó. Coincidieron los 90 resultados completos en las tres rutas; siempre se conservó un proceso nuevo por comprobación. Seis pruebas del CLI emitido a JS pasaron con DSH fixture. Reproducir en Linux con `bash build-compiled-core.sh <Alaira> <tsc-local> <directorio-nuevo> <node_modules/@types>` y luego `node --experimental-transform-types --no-warnings compiled-verifier-bench.mjs <Alaira/alaira-core> <directorio-nuevo>`. El SHA del commit de origen aporta procedencia; el digest del código ejecutado se calcula aparte.

El evaluador de campaña fija el registro de evidencia y el digest de perfil, no una referencia editable por quien llama. También verifica la identidad del evaluador justo antes y después de una tarea, además de al devolver el resultado. La deriva no se registra como verificación aprobada y conserva los tokens que ya se observaron. Las pruebas cambian el objeto de opciones original mientras corre una evaluación e introducen una deriva de identidad después de gastar; no cambian el scope del recibo ni pierden el costo.

## Reservas durables de evidencia: agrupar no elimina el commit

La opción de host `groupEvidenceReservations` agrupa las reservas que ya están listas, nunca el uso observado ni el cierre de cada tarea. El grupo se publica por completo o se revierte. Ninguna tarea se despacha antes de confirmar su reserva, y si una tarea ya reservada no se despacha tras observar un fallo, queda asentado su uso cero. Los tests cubren una reserva duplicada que revierte todo el grupo y una ruta válida con recibos uno a uno. La ruta auditada también fija los overlays directos de arranque aportados por el host, sin afirmar que sus imports queden atestados.

En SQLite WAL con sincronía FULL (resultados locales, no versionados), 1 024 reservas: grupos de ocho **22,20 → 8,62 ms (2,58×)**; grupos de tres, **22,20 → 23,64 ms**, sin mejora. La comparación con SDK compilado y tres slots (resultados locales, no versionados) conserva 72 observaciones exactas con o sin grupos, pero el tiempo total no baja: limpio **5,89 → 6,23 s** y denegado **5,63 → 6,07 s**. Por eso no se activa por defecto. Compiten solo los modos de reserva, no se cambia aislamiento ni se evita trabajo de verificación.

La validación del archivo abre solo archivos regulares, compara el digest de todos los bytes con buffers de hasta 64 KiB y drena grupos de hasta cuatro lecturas. Si coinciden dos fallos, devuelve el primero según el orden del perfil, no según cuál tarea terminó primero. El caso de 128 prompts chicos pasó **30,80 → 14,09 ms (2,19×)**; 512, **95,82 → 55,83 ms (1,72×)**, con el mismo perfil, mientras que 32 archivos de 512 KiB pasaron **31,38 → 25,45 ms (1,23×)**. Es verificación de archivo, no lectura de los datos del modelo ni inferencia. Recibo (resultados locales, no versionados). La prueba final de overlays directos fijados (resultados locales, no versionados) conserva los cuatro resultados verificados sin proveedor real.

## El ledger no publica una marca antes de confirmar su archivo

El host de archivos locales confirma en Linux/POSIX bytes y nombres de la revisión que va a referenciar antes de comprometer la marca o el rollback. La publicación del puntero sincroniza el archivo temporal antes del rename; conserva la reserva SQLite hasta confirmar el nombre, y un retry con el mismo contenido no omite la sincronización. No se fuerza el flush de todos los candidatos rechazados. La última confirmación puede reutilizarse en un store inmutable de confianza, pero los bytes se vuelven a verificar. Un adapter sin barrera física mantiene la verificación; Windows no tiene aquí la misma garantía de sincronía de directorio.

Una prueba inyecta un error de la barrera y verifica que ni el ledger ni el puntero avanzan. El modelo finito (resultados locales, no versionados) compara bytes visibles pero todavía no confirmados frente a datos y nombres confirmados, incluyendo un resultado positivo recuperado. Esto depende del almacenamiento local y de que el archivo sea inmutable en su raíz controlada; no se probó un corte real de energía.

La prueba positiva del launcher con SDK compilado (resultados locales, no versionados) ejecutó una ronda completa en un directorio desechable, con dos candidatos que editaban la misma ruta. Un proveedor puramente sintético responde a un marcador del prompt para ejercitar la rama de mejora. Se aprobó el merge, se comprobó que el archivo activo tenía el SHA-256 del último cambio declarado y que la marca del ledger referenciaba ese mismo archivo. No se activó ningún perfil de usuario y no se infiere calidad de un modelo real de esta prueba. Repetir con `node --experimental-transform-types --no-warnings audited-positive-promotion.mjs <Alaira> <DSH-compilado>`.

Última suite completa de código en `13dd3d93b2`: N0 2/2; N1/N2 575/601, 0 fallos, 26 omitidas; N3 0.

## La observación pertenece al resultado que el evaluador devolvió

El adapter puede conservar referencias a su propio resultado. Antes, la comprobación asíncrona de identidad abría una ventana: después de sumar diez tokens, otro callback podía convertir el resultado en `fail`, registrar una violación y cambiar esos diez tokens a cero para el recibo. Ahora el núcleo toma una proyección de costo, clasificación, auditoría y los campos permitidos de la traza antes de esa espera; el agregado y el asiento usan los mismos datos. No se copia la evidencia de metering que el agregado no usa ni una traza de held-out.

En el checkpoint sellado la cantidad de repeticiones y la membresía ya no pueden cambiar después de fijar el presupuesto. Se congelan la solicitud y el plan antes del primer `await`. Una solicitud sin prefijo no aporta una propiedad JSON `undefined`; los digests de solicitudes con prefijo no cambian. Se exige identidad y autoridad vigentes antes de la reserva, antes y después de cada llamada y justo antes de asentar la salida. Se conserva el costo observado y se registra un fallo si la autoridad cambia durante la lectura final de auditoría: la reserva de un uso no se devuelve. El recuento de ejecuciones describe solo observaciones válidas. Esto delimita el intervalo monotónico de decisión local, no prueba que el adapter no pueda mentir sobre el backend o restablecer una identidad entre probes.

Seis regresiones fallaron con el código anterior y pasaron con los cambios. Los contraejemplos que usan el checkpoint emplean su presupuesto SQLite real, sin modelo: mutación tardía de solicitud/plan, ausencia de mensajes, revocación antes del despacho, revocación durante la auditoría final y cambio de evaluador después de gastar. Hay controles positivos de asentamiento y relectura. Verify para `95339fe9db`: N0 2/2; N1/N2 581/607, 0 fallos y 26 omitidas; N3 0.

## Comprobar valores de identidad sin recalcular dos hashes

Normalizar la lectura del driver conserva el conjunto completo de campos propios permitidos. Sus valores son escalares; por eso un objeto con las mismas claves propias y los mismos valores representa la misma identidad canónica, sin depender del orden de inserción. La comparación ahora usa esa igualdad exacta, no dos SHA-256 por probe. Cambiar fuente, engine, digest, versión o dispositivo, o quitar un valor antes presente, sigue dando error; no se cachea la lectura del driver. Los SHA-256 de las identidades persistidas no cambian.

En cinco pares alternados de **100 000 probes** en memoria: **534,77 → 86,54 ms (6,18× para esta comprobación)**, mismas invocaciones al resolver y 98 casos de clasificación iguales, con campos faltantes, desconocidos o alterados. Es un costo de CPU del núcleo, no una mejora de lectura de modelos ni del tiempo total. Mediciones y comparación (resultados locales, no versionados). Repetir exportando `alaira-core/src` del commit `95339fe9db` a otra raíz y ejecutar `node --experimental-transform-types --no-warnings native-identity-bench.mjs <Alaira-antes> <Alaira-después>`.

## El prompt evaluado sale de los bytes confirmados por el archivo

Antes, la preparación del candidato primero guardaba los artefactos y luego volvía a abrir los archivos editables para construir el patch de DSH. El nuevo fold toma solo los buffers cuyo digest acaba de verificar y cuyo archivo se publicó, avanza en el orden declarado con un máximo de cuatro buffers en vuelo y no devuelve la proyección hasta confirmar la revisión. Así una edición tardía del archivo editable no puede cambiar el prompt que se asoció a ese digest. El launcher entrega al SDK concreto un texto canónico inmutable; cada tarea escribe esos mismos bytes en su raíz temporal. Los adapters de prueba que ya usaban una ruta conservan esa interfaz. La variante no altera el orden de overlays ni comparte sesiones.

La prueba de archivo edita la fuente después de archivar y confirma que la proyección coincide con los bytes archivados; el SDK fixture registra el SHA exacto que recibió tras cambiar el objeto de opciones original. La campaña positiva con el SDK compilado volvió a producir el mismo perfil, el SHA exacto del último patch del merge y la misma secuencia de verificación. No se tocó ningún perfil de usuario.

En la preparación de un archivo nuevo, 128 prompts **39,09 → 39,38 ms** y 512 prompts **148,05 → 146,35 ms**, con SHA de perfil y patch idénticos. No se demuestra una aceleración material en este tramo: el beneficio es no depender de una segunda lectura de la fuente editable. Recibo pareado (resultados locales, no versionados); reproducir con `node --experimental-transform-types --no-warnings archived-prompt-prep-bench.mjs <Alaira-antes> <Alaira-después>`, con `alaira-core/src` exportado de `c3be3cb1df` en la primera raíz.

Verify del SDK con proyección de archivo `be5c3018e6`: N0 2/2; N1/N2 585/611, 0 fallos, 26 omitidas; N3 0.

La proyección tampoco puede reescribir los metadatos ya digeridos del artefacto. El fold recibe referencias congeladas después de validar los bytes. En la regresión sellada, el runner exige el digest registrado del protocolo, suite, identificador y par ordenado antes de leer los recibos. Un presupuesto que admite ambos checkpoints por separado no autoriza intercambiar sus papeles ni aplicar una regla a otra suite. Las pruebas usan SQLite real para distinguir una política no registrada de una política válida cuyos recibos todavía no existen. Esto no activa el rollback sellado en el launcher ordinario.

Verify del cambio de política sellada `30f8465724`: N0 2/2; N1/N2 586/612, 0 fallos y 26 omitidas; N3 0.

## Proyectar archivos pequeños concurrentemente sin agrupar cuerpos grandes

El proyector abre lotes de hasta cuatro y anticipa solo cuerpos de hasta 64 KiB, con buffers de hasta el tamaño observado más un byte de comprobación. Un cuerpo mayor se lee de a uno. El proyector conserva el orden del manifiesto y comprueba cada SHA antes de llamar al reducer. Drena y cierra los archivos del lote aun ante fallo. Un error posterior de lectura no sustituye el primer error de lectura o del reducer en el orden del manifiesto. La memoria adicional del proyector está acotada a cuatro buffers pequeños más un cuerpo grande; esto no limita los valores que el propio reducer decida conservar.

Proyección exacta sobre el mismo archivo: **29,63 → 12,62 ms** para 128 prompts, **113,17 → 48,29 ms (2,34×)** para 512, **44,35 → 21,57 ms (2,06×)** para 192 con tres cuerpos grandes y **37,76 → 33,12 ms** para 24 cuerpos de 512 KiB. Siete pares alternados con el mismo SHA del resultado en cada perfil. Mediciones (resultados locales, no versionados); repetir `node --experimental-transform-types --no-warnings parallel-verified-fold.mjs <Alaira-antes> <Alaira-después>` exportando `alaira-core/src` de `30f8465724` para el control.

## Los metadatos siguen vigentes al cruzar una espera

El probe nativo y la reserva son efectos distintos: una respuesta nativa idéntica no prueba que los metadatos del driver sigan iguales después de la espera. Ahora se comprueban después del probe y del callback de reserva, antes de despachar y asentar, y antes de devolver una evaluación tras la auditoría. En cuatro contraejemplos el código anterior despachó antes de detectar la deriva, asentó una clasificación después de una deriva o devolvió una evaluación con metadatos vencidos. Los tests actuales no inventan otro gasto ni reescriben recibos completados antes de una deriva final.

La huella persistida se sigue calculando sobre los mismos bytes canónicos. La cerca compara los campos exactos de la forma estándar y usa igualdad de valores JSON para extensiones, incluidas sus claves propias y el orden de los arreglos. La variante inicial que volvía a serializar extensiones en cada cerca se descartó. En la campaña totalmente en memoria, **132,94 → 31,87 ms (4,17×)** en la forma estándar y **114,31 → 47,61 ms (2,40×)** con metadata extendida. Cada brazo conserva las mismas observaciones completas, auditadas y en orden, con el mismo digest; no incluye SQLite, procesos hijos ni inferencia. Mediciones (resultados locales, no versionados); repetir con `node --experimental-transform-types --no-warnings campaign-fence-bench.mjs <Alaira-antes> <Alaira-después>` y el mismo control `30f8465724`.

Verify de `337e979bb9`: N0 2/2, N1/N2 593/619, 0 fallos, 26 omitidas, N3 0. La campaña positiva completa con el SDK compilado volvió a producir exactamente el mismo recibo.

## Qué tarda el SDK auditado sin inferencia real

En tres pares de muestras por ancho, seis tareas por muestra, la inicialización (creación del proceso más el handshake) representó **76–82 %** de la mediana por tarea. Anchos 1/2/3/4 en la cola limpia: **13,66 / 7,33 / 5,56 / 5,46 s**. Con la denegación esperada: **13,35 / 8,09 / 5,45 / 5,06 s**. El ancho cuatro apenas mejoró la mediana limpia y su rango fue más variable; no se cambia un ajuste por defecto con estos datos. El recibo distingue preparación, arranque, turno, auditoría, cierre y verificación con limpieza; las medianas de cada tramo no se suman para inferir una cola. El diseño conserva un proceso, workspace y SQLite por tarea.

Coincidieron las 144 observaciones medidas de clasificación, auditoría y costo dentro de cada caso; hubo dos controles de calentamiento aparte. Perfil numérico local del SDK compilado (resultados locales, no versionados). Reproducir en Linux: `node --experimental-transform-types --no-warnings alaira-sdk-phase-width.mjs <Alaira> <DSH-compilado> 3 6`. El origen de la medición fue `337e979bb9`; no incluye proponente, promoción ni inferencia real.

## La auditoría del turno no sustituye el cierre del proceso

La ruta auditada no verifica ni admite un artefacto hasta observar el ACK válido de `shutdown` seguido por una salida limpia con código cero, sin señales ni escalamiento. Antes, un turno auditado podía terminar en resultado aceptado si el proceso desaparecía sin responder, respondía mal o salía con error. Un proceso que responde pero se queda vivo se termina y tampoco produce una verificación. El costo y los intentos observados quedan disponibles para el asiento de interrupción. La recuperación de recursos comparte el mismo cierre, aun si el primer consumidor exige un cierre limpio y otro solo necesita drenar el proceso. No cambia el comportamiento de cierre no auditado ni se atestiguan efectos que el SDK pueda ocultar dentro de sus disposers.

Cuatro controles de cierre contra el CLI fixture fallaron con el código anterior y pasan con la cerca. No requieren red, modelo ni cambios en el SDK compilado.

Verify de `5e396f3db7`: N0 2/2, N1/N2 597/623, 0 fallos, 26 omitidas, N3 0. Smoke del SDK compilado con cierre exigido (resultados locales, no versionados): mismas cuatro observaciones limpias y con denegación, serial y paralelo. También coincidió exactamente el recibo de la promoción positiva temporal.

## Una respuesta directa del proveedor no es una auditoría de política

El launcher ordinario ahora declara la cobertura R2 no disponible para ambos hosts integrados sin una composición auditada. Las respuestas y tokens de una evaluación directa siguen registrándose, pero un candidato no obtiene una marca ni se activa solo porque un lector vacío devolvió cero. El control negativo sustituye localmente el transporte completo por un fixture: un candidato que antes se promovía tras un resultado perfecto y costo completo ahora recibe `R2 / r2-audit-unavailable`, aun si el JSON del proveedor dice «auditoría completa». La ruta auditada de embedding y las pruebas del contrato aislado conservan su comportamiento. No hubo conexión con el proveedor.

Verify de `25ceea8b79`: N0 2/2, N1/N2 598/624, 0 fallos, 26 omitidas; N3 0.

## Una cuenta sin llamadas no certifica tokens completos

La campaña y el checkpoint sellado comparten la comprobación de unidad, rangos y coherencia mínima de cobertura. Un checkpoint cuyos tokens positivos no tienen ninguna llamada observada conserva esos tokens como cota inferior, no como costo certificado. Si la observación trae un contador inválido o que excede la suma representable, se conserva lo que sí se pudo observar, sin inventar gasto ni perder un contador íntegro independiente. Los lectores de recibos rechazan una afirmación durable internamente imposible, incluso en un recibo de fallo. El resultado de tarea, los tokens y el derecho a decidir siguen separados.

Los agregados se validan al recorrer las observaciones del recibo, sin construir listas temporales para volver a contarlas. Para 35 recibos de 8 192 observaciones, completados **90,76 → 91,53 ms** (sin mejora material), fallidos **133,58 → 77,97 ms** en esta medición. Los dos brazos retornaron exactamente los mismos datos para las entradas válidas. Recibo de decodificación en memoria (resultados locales, no versionados). Repetir `node --experimental-transform-types --no-warnings sealed-receipt-fold.mjs <Alaira-antes> <Alaira-después>` con fuente previa a este cambio (por ejemplo, `25ceea8b79`).

Verify de `c3084ad0f7`: N0 2/2, N1/N2 602/628, 0 fallos, 26 omitidas; N3 0. La regla compartida de tokens vive en dominio puro, sin excepciones de arquitectura.

## El asiento de costo solo puede cerrar la operación que lo abrió

En el prefijo vacío la suma es cero y no hay operación pendiente. Cada apertura fija secuencia, ronda y etapa sin cambiar la suma. Al asentar, el único pendiente debe coincidir una sola vez y la suma declarada debe coincidir con la de los componentes aplicados; los demás eventos no pueden alterar ese total. Por inducción, la suma no disminuye ni se cuenta dos veces. Una observación incompleta, una interrupción o un pendiente veta empezar otro trabajo. Un recibo posterior no cubre una evaluación previa que nunca tuvo asiento. Una intención de promoción todavía no comprometida requiere costos de base y selección comprobados de su propia ronda; una marca ya comprometida puede reconciliarse sin nueva inferencia.

Si un contador acumulado de propuesta se reinicia, el delta deja de ser conocido; nunca se convierte en crédito. Se retienen por separado las llamadas válidas y, ante overflow, el total individual comprobado como `uncombinedTotal`, con un acumulado seguro incompleto. No se baja el presupuesto consumido. Ocho prefijos contradictorios y un reinicio de contador fallaron con el código anterior; ahora no despachan ni promueven. También hay controles de recuperación positiva, intención con costo pendiente, marca ya comprometida, overflow y hueco histórico.

El fold consume la misma instantánea ya verificada del journal; no omite comprobaciones de SQLite. En CPU, 45 recorridos de 98 304 filas válidas pasaron de **286,58 a 33,04 ms (8,67×)**, con la misma suma y estado y sin conjuntos temporales de recibos. A 12 288 filas fue **13,10 → 3,32 ms**. No incluye lectura de SQLite ni la reanudación completa. Mediciones y reproducción (resultados locales, no versionados), ejecutar `node --experimental-transform-types --no-warnings campaign-cost-replay.mjs <Alaira>`.
