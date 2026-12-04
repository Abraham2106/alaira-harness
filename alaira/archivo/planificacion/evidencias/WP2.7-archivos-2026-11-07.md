# WP2.7 — Archivos de evaluación separados del equipo

7 de noviembre de 2026. Commit `e1977159d6`, `alaira/main`, hooks normales aprobados, sin push. Ejecución directa, sin subagentes.

`ModelTaskEvaluator` ahora admite tareas `files`. Ofrece únicamente `read_file`/`write_file`, operando sobre fixtures y un mapa de outputs propio de esa evaluación. No abre rutas del sistema, no ejecuta scripts y no adquiere GPU. Las tareas de texto conservan su herramienta de contenedor. No se habilitan sesiones generales, un RPC ni una UI nueva.

Los archivos de entrada son fallback de lectura y no se modifican. Cada escritura valida rutas relativas, campos exactos, cantidad de archivos y bytes UTF-8 acumulados; solo se aplica después de persistir el allow y revalidar autoridad. Una escritura inválida conserva la salida previa. El verificador recibe los archivos escritos por la herramienta del host, excluyendo fixtures intactos y afirmaciones del modelo: decir que se creó un archivo no puede aprobar la tarea.

El informe del proceso iniciado antes de la pausa fue terminal y registró **22/22 casos aprobados, sin omitidas**; no se lanzó una copia. Incluye pruebas de lectura/escritura con auditoría SQLite real, rutas de escape, parámetros de autoridad falsificados, exceso multibyte, cuotas atómicas, archivo del host no accesible, afirmación final sin escritura y revocación entre decisión y mutación. También conserva el caso anterior de contenedor real con modelo de prueba; no es una baseline de modelo nativo. [Informe sanitizado](WP2.7-archivos-tests-2026-11-07.json).

Al reanudar se corrigieron lint/formato y se sustituyeron assertions non-null por captura tipada y comprobación explícita. Tipos del paquete EXIT=0, lint final EXIT=0, bundle final 60,23 kB e importación de su export compilado aprobados. Par README EN/ZH consistente; hooks de traducción, lint, espacios y vendor pasados. No se repiten las pruebas de GPU ya acreditadas en el checkpoint de Nemotron.

Archivos: nuevo `packages/alaira/task-suite/src/evaluation-files.ts`, integración puntual en `model-evaluation.ts`, casos en `tests/model-evaluation.spec.ts` y README EN/ZH/registro del par. Sin dependencias adicionales ni cambios de persistencia. La ejecución de modelos sigue prestada al owner de su driver; el contenido leído forma parte de su contexto y sus políticas de caché siguen bajo ese owner.

Pendientes: captura Git real, medición nativa del caso de archivos, baseline de varios casos y repeticiones con configuración identificada, agregación, UI y resto de WP2.7/G2. No se declara otra puerta cerrada. Mantener RC aplazado, DeepSeek oficial excluido y telemetría/envíos apagados.

Reversión: dejar de ofrecer el modo `files` y revertir únicamente este commit. No borrar auditoría ni bases de runs; el modo nuevo no escribe archivos del usuario ni migra datos persistidos.
