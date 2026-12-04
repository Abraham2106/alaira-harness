# Checkpoint 20 — compilación integrada y registros privados

## Resultado comprobado

La sesión 55685 ya no existe. Sus logs finales acreditan la terminación de ambos comandos, en el orden previsto, sin reiniciar la compilación:

- `build:artifacts`: 7 aprobados, 0 fallidos, 0 omitidos; 305,06 s; 327 artefactos de cliente.
- `build:check`: 2 aprobados, 0 fallidos, 0 omitidos; 203,20 s.

Los logs son `foundation-delivery-artifacts.log` y `foundation-delivery-check.log`, en el directorio de ejecución privado. Esta compilación incluye los cambios de métricas nativas y captureSupported del checkpoint 19. Las modificaciones posteriores de este checkpoint solo afectan exclusiones Git y documentación; no se repitieron suites ni builds.

## Protección añadida

`.gitignore` excluye por nombre exacto los registros execution-profiles, model-definitions, model-profiles, chat-settings, library v1/v2 y models-root, además de los temporales usados por sus escrituras atómicas. Evita incorporar rutas, hardware, preferencias o vínculos de chats si alguien elige un directorio de datos dentro del repositorio. No elimina archivos ni altera datos existentes.

`git check-ignore --no-index` confirmó las exclusiones; `git ls-files` no encontró registros con esos nombres ya versionados. La receta pública `packages/host/local-models/src/model-recipes.ts` sigue sin estar ignorada. La protección no equivale a una auditoría de todo el historial ni garantiza que otros archivos carezcan de información privada. Los perfiles portables se comparten mediante exportación explícita, separada del registro privado.

## Alcance pendiente confirmado

El SDK QVAC instalado expone `LoadedModelInfo` con modelId/modelType/handlers y fitProbe opcional. El plan del estimador no demuestra el contexto ni el dispositivo realmente aplicados. No convertirlo en readback ni declarar perfiles reproducibles QVAC terminados. Falta resolver esa captura y su restauración con garantías explícitas. LM Studio requiere validación positiva con una instalación existente; no se instaló automáticamente. La revisión visual sigue pendiente por el bloqueo del navegador de Work observado anteriormente.

El objetivo AH-FOUNDATION-001 permanece en progreso. GPU RTX 2050 y telemetría desactivada se mantienen; este checkpoint no inició motores ni modificó esas políticas.
