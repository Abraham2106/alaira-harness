# Artefactos para Alaira Harness

Fecha: 2026-11-02. Estado: implementación entregada; [evidencia y límites de verificación](../planificacion/evidencias/Artifacts-2026-11-02.md). La revisión visual final queda a disposición del usuario.

## Entrega autorizada

Artefactos locales SVG, Markdown y HTML, creados y actualizados por herramientas del agente, con tarjeta en el chat, vista previa, código, descarga y revisiones recuperables al reabrir la conversación. La interfaz usa Artifacts; no se utiliza la denominación lighter. Sin servicios cloud, React/JSX ni generación de instalador.

## Piezas existentes verificadas

- `packages/deliverables/tool-present`: declara archivos accesibles mediante el filesystem de la sesión y registra `deliverables/presented`; no copia el contenido ni conserva versiones. Por sí solo no satisface la persistencia de artefactos.
- `packages/client/ui-deliverables`: tarjetas al final del turno, apertura de entregas y vínculo con la barra lateral; ofrece puntos que se pueden reutilizar para abrir artefactos.
- `packages/client/ui-sidebar-documentpreview`: visualizadores de Markdown, código, imágenes y HTML. El modo básico HTML usa DOMPurify y CSP restrictiva. El modo interactivo depende actualmente de opciones de desarrollador y puede leer archivos relativos mediante callbacks del host; un artefacto no debe heredar esas capacidades automáticamente.
- Los plugins deben mantener la lógica de negocio fuera de componentes de presentación, usar las suscripciones/recursos inyectados y no importar valores de otros plugins de interfaz.

## Trabajo siguiente

1. Seguir la persistencia y las APIs de archivos/adjuntos existentes para elegir cómo conservar contenido y revisiones sin crear un almacenamiento duplicado ni modificar formatos existentes innecesariamente.
2. Implementar la herramienta de creación/actualización, su resultado durable y la autorización por sesión, con límites de tamaño y manejo de fallos.
3. Conectar tarjetas y panel de artefactos, con vistas de resultado/código, descarga y navegación de revisiones.
4. Aislar el contenido por formato: sin credenciales, filesystem, herramientas o red por defecto; no ejecutar contenido parcial. Mostrar errores recuperables.
5. Compilar, comprobar tipos y documentar contratos/limitaciones. No ejecutar suites de tests por instrucción del usuario. Actualizar la app sin interrumpir una generación activa.

## Evidencia de investigación

No hay índice CodeGraph en la raíz. Leídas las instrucciones aplicables y la arquitectura Cordis. Aplicadas Ponytail y Modern Web Guidance; la búsqueda identificó las guías security y sanitize-untrusted-html. Las referencias técnicas son orientación para el aislamiento, no una razón para sustituir los visualizadores ya existentes.

## Checkpoint de implementación

Se añadió `artifact` al plugin tool-present para SVG, Markdown y HTML; revisiones completas en `artifacts/revision`, sin otra base de datos. La actualización exige id y revisión esperada dentro de la sesión; la asignación y el append son síncronos. Límites configurables por revisión y documento.

El cliente ui-deliverables incorpora tarjetas por turno, acceso desde el resultado de herramienta, panel lateral con vista previa/código, descarga y selección de revisiones. Un recurso de cliente obtiene las revisiones nuevas por JSON autenticado y lee también sesiones frías mediante sessionQuery. Los previews son estáticos, sanitizados, con CSP restrictiva e iframe opaco sin scripts ni acceso al host. No heredan el modo HTML interactivo de las opciones de desarrollador.

Las compilaciones focalizadas del tool y de ambas caras de ui-deliverables pasaron antes de los últimos ajustes de UI. Dependencias enlazadas offline desde caché, sin scripts ni descargas. Se inició el registro de compatibilidad del nuevo evento; el catálogo debe generarse y comprobarse antes de ejecutar la función. Pendientes: terminar documentación/emparejamiento, compilar la integración final, comprobar el artefacto visible y actualizar la app cuando no haya generación activa. Sin suites de tests ni nuevo instalador.

La dirección de producto posterior está en [base fundacional](base-fundacional-alaira.md): terminar lo local antes de RC y self-improving. No amplía este objetivo a implementar esas dos propuestas.
