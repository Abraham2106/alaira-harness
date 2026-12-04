# Revisión independiente del backend local

Fecha: 2026-10-24. Alcance: `packages/host/local-models/src/{library,catalog,catalog-cache,engines,index}.ts`, y admisión existente en `packages/client/connection/src/rpc-host.ts`. Revisión del código y pruebas enfocadas; no auditoría de seguridad de todos los motores nativos de terceros.

## Hallazgos corregidos y verificados

1. **P1: pérdida del archivo si falla guardar su eliminación.** `LocalLibrary.remove` eliminaba físicamente el modelo antes de persistir la biblioteca. La prueba independiente inyectó un fallo de persistencia y reprodujo ENOENT al intentar leer el archivo que debía conservarse. La corrección renombra temporalmente el archivo, persiste la retirada y solo entonces lo elimina; ante fallo restaura archivo y referencia. Regresión ahora aprobada en `tests/review-security.spec.ts`.

2. **P2: límite de respuesta aplicado después de cargarla completa.** `onlineJson` llamaba `response.text()` antes de comprobar 12 MB; una respuesta externa podía consumir memoria sin ese límite efectivo. La prueba independiente demostró que consumía todos los bloques y no cancelaba. La corrección cuenta bytes mientras lee el stream y cancela al superar el límite. Regresión ahora aprobada.

3. **P2: dos inicios de Ollama podían crear procesos simultáneos.** La promesa de exclusión se asignaba después de consultar el ejecutable, dejando una ventana entre awaits. La corrección asigna la operación compartida antes de la primera espera; inspección del código confirmó que los inicios concurrentes comparten esa operación. No se lanzó un instalador ni se interrumpió un servidor ajeno como parte de esta revisión.

4. **P2: rollback de biblioteca podía sobrescribir commits concurrentes.** La restauración anterior reemplazaba la lista completa, y migraciones simultáneas podían interferir con las rutas guardadas. El backend añadió exclusión para transacciones de almacenamiento y restaura solo la entrada retirada. La prueba de fallo de eliminación verifica el resultado individual; la exclusión se revisó en código.

## Controles inspeccionados

- Las rutas API llaman `connection.requestRejection` antes de ejecutar operaciones; la implementación existente comprueba Host/Origin y autenticación de Peer. Los métodos se validan y los POST exigen JSON con límite de cuerpo. Esta revisión no sustituye las pruebas HTTP de composición del coordinador.
- Los identificadores del catálogo y las revisiones inmutables se validan. Las descargas manualmente siguen solo HTTPS hacia dominios de Hugging Face permitidos, validando cada redirección antes de realizarla. La selección no acepta una URL arbitraria del navegador.
- Los nombres del repositorio no determinan una ruta local: los archivos administrados usan SHA-256 y las descargas parciales usan UUID. Los archivos externos importados no se eliminan desde la biblioteca. Las rutas administradas se comprueban y las hojas symlink se rechazan en escrituras.
- Las descargas verifican tamaño y SHA antes de publicar un modelo. Las migraciones conservan los originales y verifican los destinos.
- El motor solo detiene el proceso guardado por su propia instancia. Winget recibe argumentos constantes, conserva comprobaciones del instalador y usa alcance de usuario. La cancelación identifica el árbol iniciado por esa instancia.
- Las peticiones del catálogo contienen consultas y repositorios; no incorporan inventario de hardware, sesiones ni conversaciones. La evaluación de hardware y los endpoints del motor son locales. No se encontró un emisor de telemetría nuevo en este paquete.

## Evidencia ejecutada

`node node_modules/vitest/vitest.mjs run packages/host/local-models/tests/review-security.spec.ts packages/host/local-models/tests/activation.spec.ts packages/host/local-models/tests/qvac-adapter.spec.ts`: **11/11 aprobadas** después de las correcciones. Las dos regresiones independientes iniciales fallaron primero contra la versión anterior, demostrando los defectos. La tercera verifica que iniciar una transferencia se rechaza mientras otra transacción mantiene el almacenamiento ocupado.

`node node_modules/typescript/bin/tsc -b packages/host/local-models/tsconfig.json --pretty false`: aprobado.

## Cierre

La revisión detectó además que una transferencia podía comenzar mientras una migración esperaba una copia. El propietario añadió comprobaciones de transacción antes y después de resolver metadatos en enqueue, y al iniciar resume/transfer. La tercera regresión independiente aprobó el rechazo durante otra operación de almacenamiento. Los hallazgos materiales de esta revisión están corregidos; no quedan pendientes de esta revisión del paquete.

No se verificó resistencia frente a un proceso local malicioso que ya tenga los mismos permisos y sustituya enlaces/archivos entre comprobaciones del sistema de archivos. No se acreditaron herramientas nativas con TinyStories: el modelo técnico solo comprobó generación y cancelación.
