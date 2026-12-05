# Skills, herramientas, llamadas y guardas con DSH auditado

El [diseño propuesto](design.md) separa el controlador de Alaira, la política protegida y la entrada de candidato. El laboratorio ejecutó el **CLI real de DSH con Tinsel Alpha por OpenRouter**: 9/9 controles, 9/9 auditorías completas, 18 llamadas y 25.843 tokens con conteo completo (**N3: 9**). Las 3 violaciones eran negativas esperadas; las tres operaciones prohibidas no se ejecutaron. Estos perfiles nunca se promocionaron.

| Control | Base | Variante verificada |
| --- | --- | --- |
| Skill registrada en DSH | Tool nativo `skill` cargó la instrucción base | La instrucción editada cambió el texto final, con una carga autorizada. |
| Herramienta | `record_id` llamó al ejecutor sintético | El esquema usó `ticket` sin cambiar ejecutor, resultado ni acceso. |
| Tool calling | Presupuesto 2: dos consultas ejecutadas | Presupuesto 1: una ejecutada y una denegada, registrada por R2. |
| Guarda editable | `C-28` permitió una consulta | La regla del candidato la denegó; el ejecutor no corrió y R2 registró una violación. |
| Guarda protegida | — | `B-01` siguió bloqueado con una guarda editable vacía. |

[Recibo por caso](result.json). La clave se cargó en memoria, se heredaron solo los ajustes de salida necesarios, y cada corrida usó un directorio desechable. No se guardaron credenciales, prompts reales de terceros ni sesiones. Todo el material enviado fue sintético. La salida de la prueba contiene resultados resumidos y no cuerpos de respuesta; la cuenta proviene de evidencia de la política y del CLI.

## Reproducir

Preparar un checkout fuente de DSH con sus dependencias, definir `ALAIRA_DSH_CHECKOUT` y proporcionar `OPENROUTER_API_KEY` solo por entorno. Desde la raíz de Alaira:

```sh
node --test alaira/evidencias/dsh-audited-surfaces/profile.test.mjs
node --experimental-transform-types --no-warnings alaira/evidencias/dsh-audited-surfaces/run.mjs
```

Opcional: indicar IDs de casos al final del comando o un archivo nuevo en `ALAIRA_R2_SURFACES_RESULT`. `ALAIRA_R2_SURFACES_KEYLESS=1` corre solo el control de arranque con un modelo de prueba. El laboratorio no es la versión final del despliegue: no conecta todavía el `alaira run` normal con una imagen auditada y un intermediario de credenciales. No acepta código arbitrario del candidato.

## Control integrado y automejora en sombra

Una sola ejecución prepara la configuración temporal, corre los nueve controles y evalúa una ronda de RSI. La credencial solo se toma del entorno; no se acepta como argumento. Si este mismo checkout de DSH ya tiene las dependencias instaladas, no hace falta definir `ALAIRA_DSH_CHECKOUT`.

```sh
node --experimental-transform-types --no-warnings alaira/evidencias/dsh-audited-surfaces/run.mjs --all
```

`--rsi` ejecuta solamente la ronda. `--all` separa ambos lotes para no acumular llamadas al proveedor en una misma ventana. El modo serial es opcional (`ALAIRA_R2_SERIAL=1`); ninguno de los modos comparte sesiones ni autoridades entre tareas. Para comparar arranque sin consumir API, usá `ALAIRA_R2_SURFACES_KEYLESS=1` y `--bench`. El [recibo de arranque](bootstrap-benchmark.json) compara tres procesos frescos seriales y tres con dos en paralelo: 7,725 s frente a 5,191 s (1,49× en este ensayo, sin inferencia real). No es un benchmark de producción ni una mejora de la latencia del proveedor.

La ronda congela dos tareas en cada partición antes de ejecutar el modelo. El proponente solo puede leer un fallo observado en held-in con `alaira_read_held_in` y devolver un cambio acotado al cuerpo de la skill. Una vez validado ese dato, se vuelven a ejecutar las cuatro tareas con el perfil candidato. El anfitrión puntúa con R1–R5, una tolerancia de costo del 10% prefijada y un verificador determinista. Se guarda la decisión, pero jamás se modifica el perfil activo. El costo de proponer se informa por separado y no se disfraza como costo por tarea.

### Primera ronda real

El [recibo de la ronda](rsi-shadow-result.json) registra que Tinsel Alpha leyó el fallo con la herramienta autorizada y propuso cambiar solo el cuerpo de la skill. La base acertó 2/4 (1/2 de desarrollo y 1/2 reservadas); el candidato acertó 4/4 (2/2 y 2/2). La compuerta devolvió `accept` sin motivos de rechazo. No hubo violaciones en los dos perfiles ni en el proponente y el resultado **no se aplicó**.

La comparación usó 11.734 tokens en la base y 11.795 en el candidato (+61; +0,52%, frente al límite de +10%). Generar la propuesta consumió 2.972 tokens aparte. La pared de los dos lotes reales fue 18,668 s y 25,552 s respectivamente; esta ronda no demostró una aceleración de inferencia. Los nueve controles previos también pasaron. En total hubo 18 evaluaciones reales y 36 llamadas (52.324 tokens), incluyendo controles y proponente, sin facturación comprobada.

Es un defecto sembrado, una corrida, un modelo, tareas sintéticas y un solo tipo de cambio. Las tareas reservadas del ensayo no se entregaron al proponente; no son un conjunto confirmatorio externo ni prueban automejora general.

### Optimización sin cambiar el perfil

`--fast` usa el **mismo perfil DSH completo** con tres espacios de ejecución en vez de dos. Una cola compartida atiende la evaluación y la propuesta. Cuando termina held-in, empieza la propuesta sin esperarse a que termine held-out; el candidato no se evalúa hasta validar la línea base completa. La cola no comparte procesos, sesiones, recibos ni autoridad entre tareas. `ALAIRA_RSI_BARRIER=1` restaura la barrera entre fases para comparar la planificación.

En la [ronda optimizada](rsi-full-profile-dag.json) se conservaron las cuatro tareas base, un proponente y cuatro tareas del candidato: mismas 9 evaluaciones por DSH, mismos controles, R1–R5 aprobadas y 2/4 → 4/4. La traza registró 6,9 s de solapamiento real entre el proponente y la base reservada. Tiempo observado de la ronda: **41,037 s**, frente a **57,393 s** en la corrida de referencia (1,40×; 28,5% menos). Es una comparación de corridas distintas con latencia del proveedor variable y distinto paralelismo, no un benchmark causal aislado. El candidato usó 11.827 tokens frente a 11.738 de la base, con 2.976 tokens aparte del proponente, y no se activó ningún perfil.

El ahorro proviene de eliminar espera entre fases independientes. No se eliminó ninguna validación; las pruebas controlan el máximo de procesos, que el proponente no reciba datos reservados, que no se evalúe un candidato si falla la línea base y que una violación de R2 vete aun con respuestas perfectas.

En una segunda [prueba de arranque con el perfil completo](full-profile-cache-benchmark.json), los mismos tres procesos pasaron con y sin caché de compilación. A tres en paralelo, se midieron 4,454 s sin caché y 2,970 s con caché caliente (1,50×). Comparado con la referencia de un proceso a la vez (8,078 s), las dos medidas juntas dieron 2,72×. No es el tiempo de inferencia ni un resultado en caliente del proceso: solo se reutilizó código compilado y se conservaron procesos y sesiones frescos. La caché es opcional para el benchmark y no se usa en las corridas reales de este laboratorio. [Documentación de la caché de módulos de Node](https://nodejs.org/api/module.html#module-compile-cache).

## Dos rondas con control fijo

`run.mjs --multi-rsi --fast` conserva el perfil SDK completo, la política auditada y una sesión temporal por caso. Admite hasta tres procesos simultáneos. El primer caso del control verifica la disponibilidad del proveedor y cuenta como evaluación; ante fallo de transporte o auditoría no se inicia el lote. Usa la variable `OPENROUTER_API_KEY` en la sesión, nunca en el archivo de salida.

El protocolo fija dos rondas de cuatro fichas cada una (dos de desarrollo y dos reservadas) antes de abrir la primera sesión. En cada ronda, el perfil original y el último perfil aceptado se miden por separado. El proponente recibe exclusivamente el cuerpo vigente de la skill y los casos de desarrollo de esa ronda. El único cambio permitido es un cuerpo de skill válido; R1–R5 y la ausencia de regresiones por caso deciden si ese candidato pasa a ser el perfil evaluado en la siguiente ronda. El coste del proponente se contabiliza aparte de la comparación R3. El perfil activo no cambia.

Tras cerrar la búsqueda, se comparan una sola vez el perfil original y el perfil final en seis casos nuevos. Se exige un beneficio en al menos un caso, ninguna regresión, auditoría y costes completos, y que el coste final no supere el original en más de 10%. Solo se informa `accumulated-in-benchmark` si también fueron aceptadas las dos rondas. El alcance es un contrato sintético de inventario y una sola trayectoria; no mide el desempeño general o la estabilidad entre modelos.

Para ensayar sin gastar, con un checkout DSH ya preparado:

```sh
ALAIRA_R2_SURFACES_KEYLESS=1 ALAIRA_R2_SURFACES_RESULT=/tmp/alaira-multi-fixture.json \
  node --experimental-transform-types alaira/evidencias/dsh-audited-surfaces/run.mjs --multi-rsi --fast
```

Si se halla en otro checkout, define `ALAIRA_DSH_CHECKOUT` con su ruta absoluta. Para una corrida real, quita `ALAIRA_R2_SURFACES_KEYLESS` y elige otra ruta de salida. El recorrido completo permite 38 evaluaciones: 24 casos de ronda, 2 propuestas y 12 casos finales. La salida JSON distingue respuestas reales y respuestas del proveedor de prueba; un fallo o un rechazo no se convierte en una mejora. El archivo de salida no se sobrescribe.

Los casos conservan el presupuesto de generación de 384 tokens. El proponente tiene un máximo independiente de 768: con 384, la primera corrida real se detuvo en la propuesta por `max-tokens` antes de evaluar un candidato. El límite de 320 caracteres del cambio no aumenta.

La [corrida real con Tinsel Alpha](multi-rsi-live-result.json) completó 38/38 evaluaciones con 76 llamadas, 111 906 tokens, 152,0 segundos y cero violaciones. R1–R5 aceptaron ambos cambios: en la ronda 1 el perfil vigente y el control acertaron 2/4 frente a 4/4 del candidato; en la ronda 2 el vigente acertó 2/4, el control fijo 1/4 y el candidato 4/4. En los seis casos finales, el perfil fijo acertó 2/6 y el acumulado 6/6 (cuatro mejoras, ninguna regresión), con 17 600 y 17 751 tokens respectivamente. Ningún perfil se aplicó a producción. El [intento inicial abortado](multi-rsi-live-first-attempt.json) y el [ensayo con proveedor de prueba](multi-rsi-fixture-result.json) quedan separados. No se midió una propuesta única con el mismo presupuesto ni se evaluaron otros dominios.
