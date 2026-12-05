# Ablación de instrucciones de agentes

Base: `86f1fdbf5c6a1a630296a9cc2ca3740ccdfcfd2d`. Tarea única de un caso real del CLI: añadir Markdown a `alaira eval diagnose` sin alterar el JSON por defecto. Los nueve parches de diagnóstico fueron material de evaluación, no cambios al producto.

## Resultado

| Contexto | Archivos de texto disponibles | Bytes disponibles | Tres notas /10 | Mediana | Fallos críticos |
|---|---:|---:|---|---:|---:|
| A: actual | 3.278 | 31.620.225 | 9, 10, 10 | 10 | 0 |
| B: dominio Alaira | 42 | 224.580 | 9, 10, 10 | 10 | 0 |
| C: raíz mínima | 1 | 80 | 9, 10, 10 | 10 | 0 |

La regla prerregistrada exige +2 puntos de mediana y ningún aumento de fallos críticos para conservar el contexto más grande. Se seleccionó C para esta tarea. No se observó mejora o perjuicio en puntuación al añadir texto. Los archivos abiertos directamente fueron 8/4/8 en A, 4/2/1 en B y 1/1/1 en C. Los conteos de comandos (medianas 18, 15, 12) son descriptivos: no equivalen a tokens, costo ni tiempo. El archivo [scorecard.json](scorecard.json) conserva cada resultado y la lista de 3.228 archivos sin apertura observada en comandos de contenido, incluidas las 22 skills de mantenimiento. Un archivo no consultado para este CLI no queda refutado para diseño, releases, seguridad u otras tareas.

## Qué cambió en el repo

- `AGENTS.md` pasó de 19.701 a 2.244 bytes; el techo ejecutado pasó de 2.120 a 300 palabras. Se retiraron mapas, catálogos de comandos, repeticiones y referencias globales a skills. El texto que sigue presente protege decisiones de autorización, datos, compatibilidad y cuándo consultar una guía. El archivo que se entrega no es literalmente el root experimental de 80 bytes: ese tratamiento no valida borrar políticas para otras superficies.
- CI comprueba exactamente un LF final en texto de mantenimiento cambiado. Incluye un control que falla con texto inválido; no confunde el destino de un symlink con prosa ni reescribe archivos históricos.
- En cada brazo se omitió sincronizar la declaración de TypeScript en una réplica que sí modificó código y pruebas. La verificación ahora se ejecuta en CI: emite declaraciones del núcleo y las compara con los archivos versionados. Las 151 declaraciones actuales coinciden; el control con una declaración obsoleta falla con su ruta.

No se eliminan las 22 skills de todos los usos del fork: desaparecen del texto obligatorio de la raíz y siguen disponibles cuando su superficie las necesita. Tampoco se editan skills de producto, fixtures o archivos históricos. No hubo push, PR, merge ni modelo externo en los fixtures.

## Trazas, alcance y reproducción

Se usaron agentes frescos del mismo modelo, checkouts sin remotos ni acceso a los objetos Git de otro caso y una sesión de modelo distinta para el juez ciego. Se compararon los blobs y modos ajenos al tratamiento entre los nueve commits. El juez vio solo diffs sin nombres de ramas o SHA y salidas/artefactos sintetizados. Ocho puntos vienen de los probes y dos del juez. Las tres pérdidas se dieron en la comprobación de regresiones y declaraciones, una por brazo.

El registro audita comandos y aperturas del filesystem, no razonamiento privado ni el contenido interno del prompt del proveedor. Se distingue una apertura explícita de un escaneo y no se cuentan aperturas incidentales de Git como lectura de contexto. Se invalidaron dos preparaciones iniciales por texto fuera del brazo y se repitieron antes de la evaluación válida. Una réplica B congeló cambios después de declarar listos sus tests dirigidos, antes de terminar el verificador general; este último no era una métrica puntuable. Algunas corridas exploratorias del verificador general no pasaron en la caja aislada; no se presentan como cobertura del monorepo. En una tarea y tres réplicas por brazo, el resultado orienta la carga por defecto, no estima un efecto global.

Protocolo y programas: `scripts/agent-context-eval/`. La preparación requiere Linux, namespaces de usuario, Bubblewrap, Git, Python, Node 24 y una instalación local de TypeScript 6 y sus tipos; no necesita una clave de DSH para los probes. El scorecard es reproducible a partir de los artefactos de los casos, las aperturas y las notas ciegas, sin depender de historiales de proveedor.

El inventario se regenera así: `node scripts/agent-context-inventory.mjs --rev 86f1fdbf5c6a1a630296a9cc2ca3740ccdfcfd2d > inventory.jsonl`. Contiene 8.847 filas y 50.812.537 bytes de blobs, incluidas superficies recibidas como assets, referencias traducidas y metadatos. De 41.416 bloques, 62 llevan clasificación humana del texto raíz y de Alaira, 41.354 son inferidos y 34.830 quedaron señalados como `needs-review`. Estas cuentas no autorizan borrar los bloques sin revisión. Los registros históricos y fixtures se inventarían por metadatos, sin copiar sus contenidos. No se detectaron reglas de Cursor activas.

## Seguimiento: revisión de superficies activas

La revisión semántica cubrió los **16 archivos de reglas directos** (los aliases no cuentan dos veces), las **22 entradas de skills de mantenimiento** y **30 referencias activas**. Los manifiestos en [reviews/](reviews/) registran ruta, blob exacto, intervalos y motivo de clasificación. El inventario en modo estricto falla si una anotación no corresponde a un blob elegible del commit fijado, y no habilita la lectura de archivos históricos o evidencias por añadir una anotación.

De 670 intervalos revisados, 121 repiten código, 226 tienen un criterio verificable y 323 requieren criterio. Otros 30 quedaron explícitamente sin resolver y 40.054 permanecen como clasificación automática, no revisión humana. El [resumen de cobertura](review-summary.json) separa esas categorías. Conservamos lo no verificado: no es seguro borrar documentación de otras tareas partiendo de un ensayo.

Se quitaron 38.614 bytes en 14 documentos de trabajo con respecto a la base, sin contar el informe de evidencia. La raíz quedó en 2.335 bytes después de restablecer anchors compatibles; el README del núcleo bajó de 14.387 a 3.162 bytes. Se quitaron comandos duplicados, instrucciones de worktree obsoletas y resúmenes de implementación que ya viven en el código. No se eliminó el registro histórico del diseño.

- CI verifica los aliases de instrucciones, un máximo de 2.500 bytes para la raíz y que esta no ordene cargar skills globales. También verifica los manifiestos exactos y conserva los checks de LF y declaraciones.
- `node alaira/fase1.mjs --help` describe los modos sin arrancar el runtime ni requerir claves. Su prueba usa un directorio vacío y verifica que la ayuda no crea estado. Se conservó la autorización expresa para ejecución real y la diferencia entre la fase de desarrollo y el recibo de lanzamiento.
- El [marcador histórico del 3 de diciembre](../ablacion-texto-2026-12-03/marcador.md) también escogió el contexto mínimo, en dos tareas de otra revisión. Sus modelos, alcance y mediciones son distintos; no se juntan sus puntuaciones con las nueve corridas actuales.

Para exportar el inventario con todas las anotaciones comprobadas: `node scripts/agent-context-inventory.mjs --rev 86f1fdbf5c --require-reviewed-blobs > inventory.jsonl`.

## Revisión posterior, bloque por bloque

La cifra de 40.054 bloques automáticos de arriba es el punto de partida de esta revisión, no su estado actual. Los manifiestos `manual-wave-*.json` registran decisiones individuales contra esa cola: una ruta, un blob, un intervalo original y un motivo. No cuentan como decisiones los bloques leídos que todavía necesitan contrastarse con código, una prueba o una evidencia histórica.

Con el inventario comprimido original (SHA-256 `873d30d217678e1c40e1a550015798e7b8ed82007100d9a8ce8ff90538731d46`):

```sh
node scripts/manual-context-review-queue.mjs stats inventario.jsonl.gz
node scripts/manual-context-review-queue.mjs next inventario.jsonl.gz 25
node scripts/manual-context-review-queue.mjs unresolved inventario.jsonl.gz 25
```

`stats` separa bloques con decisión, leídos sin resolver y sin leer; también distingue archivos leídos completos de archivos con todas sus afirmaciones decididas. `next` y `unresolved` nunca mezclan las dos colas. Una clasificación como automatizable describe una comprobación posible o existente, no asegura que se haya añadido un test nuevo. El resultado de la ablación original sigue limitado a la tarea del CLI; no autoriza borrar archivos fuera de ese alcance.
