# Artefactos locales de Alaira

Fecha: 2026-11-02. Implementación entregada en la app del workspace; sin instalador nuevo ni publicación.

## Comportamiento

- La herramienta `artifact` crea SVG, Markdown o HTML completos dentro de una conversación. El modelo devuelve el contenido por tool calling; no necesita un servicio adicional ni un adaptador de inferencia distinto.
- Un `artifact_id` identifica el documento en esa conversación. Una actualización requiere ese id y `expected_revision`; rechaza revisiones antiguas, formatos distintos e ids de otra sesión.
- Las revisiones completas se guardan en `artifacts/revision` dentro del registro existente. No se crea una segunda base ni se depende de la permanencia de archivos del workspace.
- El chat muestra tarjetas al cerrar el turno y permite abrir el documento desde el resultado de la herramienta. El panel ofrece Preview, Code, Download y selección de revisión; Latest sigue las nuevas revisiones mientras está abierto.
- Contenido parcial de una llamada no se ejecuta. Un SVG mal formado produce error de preview, conservando código y descarga. HTML se interpreta con las reglas normales de reparación del parser del navegador; no se afirma validación estricta de toda la sintaxis HTML.
- Defaults: 262.144 bytes UTF-8 por revisión y 64 revisiones por documento; ambos configurables en tool-present. Las revisiones incrementan el tamaño del historial.

## Aislamiento

La lectura es JSON autenticado sobre Connection; sus rutas exactas solo admiten el principal owner. La fuente nunca se sirve como HTML ejecutable del mismo origen. El visor usa DOMPurify, parser Markdown y un iframe sin permisos sandbox. CSP bloquea scripts, conexiones, recursos externos, frames, formularios y base URI. No hay puente hacia archivos, herramientas, cookies ni credenciales. SVG conserva referencias internas, pero no enlaces externos ni foreignObject o animación.

El código descargado es el original: al abrirlo fuera de Alaira no hereda estas restricciones. El botón lo indica. React/JSX, JavaScript interactivo, Office y servicios cloud quedan fuera de este visor. El visor de archivos existente y sus opciones de desarrollador no se sustituyen ni se heredan automáticamente.

## Evidencia real

En una conversación nueva de demostración, el modelo Nemotron local llamó `artifact` y creó:

| Título | Formato | Revisiones recuperadas |
| --- | --- | --- |
| Alaira local | SVG | 1 y 2 |
| Guía local | Markdown | 1 |
| Panel local | HTML | 1 |

El segundo pedido actualizó el mismo id SVG usando `expected_revision=1`. La API devolvió ambas revisiones. Después de reiniciar sin generaciones activas y descargar el modelo, volvió a devolver SVG con revisión máxima 2 y los otros dos documentos. La lectura sin cookie devolvió HTTP 401. La app termina disponible en loopback, con HTTP 200 y boot válido.

Se observaron las tres tarjetas y el panel SVG con sus controles mediante la interfaz real. La primera captura `Artifacts-SVG-2026-11-02.jpg` mostró una pantalla en blanco aunque el árbol accesible contenía textos: el filtro URI inicial estaba quitando atributos numéricos y de color. No se usa esa captura como prueba de render correcto. Se corrigió la sanitización para filtrar solo href externos, conservando atributos SVG; la salida del renderer actual confirma viewBox, cx, cy, r y los tres colores #4361aa en la revisión 2. El SVG generado está en `Artifacts-SVG-revision2-2026-11-02.svg`.

La automatización del navegador quedó deshabilitada en Work durante la revisión. No se modificó ese ajuste ni se utilizó un navegador alternativo para evitarlo. No se dispone de una captura final posterior a la corrección ni se afirma haber comprobado el clic de descarga en el navegador. Se revisó el callback de descarga y el documento renderizado actual; la fuente sigue disponible por API y Code.

La exportación local mediante el renderer actual, usando las fuentes realmente guardadas, produjo Markdown con un encabezado y tres elementos de lista y HTML con el encabezado y texto de su tarjeta; ambos sin elementos script. Es inspección de los documentos renderizados, no una captura del navegador ni una suite de tests. Informe: `.runtime/artifacts-preview-export.log`.

## Compilación y documentación

- Build final de artefactos: siete etapas aprobadas, 202,23 s, después de la corrección SVG y de la compatibilidad del config de present.
- Build check final: host y cliente aprobados, 47,71 s. Se ajustó el fixture existente que llamaba apply directamente para incluir los límites nuevos; no se ejecutó ese test ni otras suites.
- Catálogo de persistencia y reconocimiento del evento generados; comprobación final aprobada, 66 roots y 17 registros de historial coherentes.
- Cuatro pares documentales localizados aprobados: tool-present, ui-deliverables, subsistema deliverables y catálogo de herramientas. Generado catálogo de herramientas con `artifact` y el nuevo evento de escritura.
- `git diff --check` focalizado aprobado. Licencia y avisos de terceros conservados.
- Se enlazaron DOMPurify y micromark disponibles en caché y el servicio de recursos existente; instalación offline sin scripts ni descargas.

La generación global del catálogo de configuración encontró 21 carencias previas de JSDoc en Config de local-models. No se alteró ese módulo para ocultarlas y no se declara doc-sync global aprobado. Los límites de la nueva herramienta sí están documentados en su README.

Informes privados en `.runtime/`: artifacts-final-build.log, artifacts-final-check.log, artifacts-persistence-final.json, artifacts-demo-history.json, artifacts-demo-revisions.json, artifacts-after-restart.json y artifacts-preview-summary.json. El home, sus credenciales y los logs no se incorporan al repositorio público. La sesión de demostración permanece para el usuario; no se eliminaron sesiones previas.

## Archivos principales

En `deepseek-harness`: `packages/deliverables/tool-present/src/artifact.ts` contiene la herramienta; `types.ts` el evento; `packages/client/ui-deliverables/src/artifact-read.ts` la lectura autenticada; `src/client/artifact-registration.ts` los recursos y slots; `ArtifactCards.tsx`, `ArtifactToolRow.tsx`, `ArtifactTab.tsx` y `artifact-preview.ts` la presentación. No se modificaron el ciclo del agente ni los adaptadores llama.cpp, Ollama o QVAC para esta función.

## Probar

Recargar Alaira y abrir “Artifacts — SVG, Markdown y HTML”, o cargar un modelo y pedir: “Usa artifact para crear un SVG con un diagrama”. Para editar: “Actualiza ese mismo artefacto y conserva su id”. El modelo debe emitir una llamada válida; si no lo hace, no se interpreta una afirmación textual como un documento creado.
