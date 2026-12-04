# UI compacta — 2026-10-24

Se conserva la navegación y los componentes del Harness base. Las pestañas aparecen junto al encabezado; equipo y carpeta se despliegan solo en Motores. La biblioteca mantiene la acción principal visible y agrupa acciones secundarias. Marketplace sustituye la lista por las variantes del repositorio seleccionado y permite volver conservando la búsqueda. Los iconos proceden de ui-primitives y los textos del diccionario tipado.

## Validación ejecutada

- `node node_modules/typescript/bin/tsc -p packages/client/ui-settings-models/tsconfig.json --noEmit`: PASS.
- `node node_modules/vitest/vitest.mjs run packages/client/ui-settings-models/tests/local-models.client.spec.tsx packages/client/ui-settings-models/tests/styles.client.spec.ts --project thread-safe`: PASS, 2 archivos y 11 pruebas, después de los ajustes finales de estados vacíos/error y descargas en cola.
- `node node_modules/tsx/dist/cli.mjs scripts/verify-client-ui-i18n.ts`: PASS, 1077 archivos, antes de las últimas claves localizadas añadidas en la revisión final; el coordinador ejecuta la verificación agregada final.
- `git diff --check` sobre README y prueba modificada: PASS.

## React Doctor

`npx.cmd -y react-doctor@latest --verbose --scope changed` terminó pero escaneó 0 archivos debido a detached HEAD. Su puntuación no constituye evidencia sobre estos cambios.

`npx.cmd --offline react-doctor@latest packages/client/ui-settings-models --verbose --scope full` terminó correctamente: 47 archivos, 59/100, 41 advertencias y ningún error informado. Esta puntuación corresponde a todo el paquete; no se dispone de una ejecución basal comparable para atribuir una regresión a este ajuste.

Advertencias sobre archivos locales modificados: complejidad de `LocalMarketplacePanel.tsx:35` y `LocalModelsSection.tsx:18`, y estructura JSX duplicada de `LocalLibraryPanel.tsx:52`. Revisión: las ramas corresponden a motores, filtros y estados del recurso; la duplicación corresponde a filas de modelos detectados y archivos registrados con distintas acciones. Son observaciones de mantenibilidad de confianza alta; no se ha demostrado un defecto funcional o de rendimiento. Se mantienen como deuda localizada para evitar una refactorización adicional durante la compilación y captura.

Las otras 38 advertencias están en archivos que este ajuste no modifica: complejidad/tamaño, efectos, claves por índice, búsquedas en bucle y clones JSON de pruebas. No se hicieron supresiones ni cambios ajenos al encargo.

Diagnósticos completos locales: `${USERPROFILE}/AppData/Local/Temp/react-doctor-478bffbc-670b-4669-a9a2-6e60f66c3dbd`.

## Ajustes tras captura real

Los archivos menores de 1 GiB se muestran en MiB; un registro GGUF sin motor asignado muestra — en Motor y conserva GGUF en Formato. Los motores pendientes muestran Starting… y deshabilitan sus controles. Las etiquetas técnicas de los resultados del Marketplace se conservan bajo Details, cerrados por defecto. Typecheck del paquete pasó después de estos ajustes.
Prueba focalizada posterior a MiB, motor neutro y estado pendiente: PASS, 2 archivos y 12 pruebas. El último cambio de tags plegables pasó Typecheck; la verificación agregada final pertenece al coordinador.
