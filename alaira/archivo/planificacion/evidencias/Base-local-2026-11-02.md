# Base local de Alaira — checkpoint 1

Objetivo activo: mejorar factory, configuración solicitada/aplicada, diagnóstico, métricas, perfiles reproducibles y proveedor opcional LM Studio. Este checkpoint no cierra el objetivo.

## Código incorporado

En `deepseek-harness/packages/host/local-models/src/model-definitions.ts`: registro JSON V1 declarativo y portable, validación estricta, asociación por SHA-256 del primer shard, exclusión de campos ejecutables/rutas personales, fuentes Hugging Face con revisión inmutable, capacidades declaradas sin certificación y publicación atómica. Escrituras serializadas por la cola de control existente. Ninguna dependencia nueva ni código copiado de LM Studio.

`model-factory.ts` aplica contexto y caché declarados conservando metadatos GGUF, límites del despliegue, selección de GPU e integridad existente de todos los shards. Los parámetros de generación se resuelven en el adaptador existente; parámetros omitidos usan los valores previos. Tras el ajuste nativo de contexto, el límite de salida se acota al contexto realmente aplicado.

`index.ts` registra endpoints owner-only `/definitions`, `/definitions/save` y `/chat/configuration`. El último distingue candidato solicitado de perfil residente y señala cambios declarados de carga que requieren Unload/Load. `/chat/state` no muestra el perfil histórico cuando el motor no está listo o suspendido. La resolución de contexto consulta residencia real antes de reutilizar el perfil aplicado. Las consultas nuevas no instalan ni arrancan motores.

## Comprobaciones ejecutadas

- `node node_modules/typescript/bin/tsc -p packages/host/local-models/tsconfig.json --pretty false --incremental`: exit 0 tras los cambios de código.
- Desde el paquete, `node ../../../node_modules/tsdown/dist/run.mjs --config-loader native`: exit 0; bundle generado de 210,59 kB. Son los ejecutables ya instalados en el workspace.
- `pnpm exec tsc ...` no arrancó el compilador porque Corepack intentó obtener pnpm 11.28.5 y DNS devolvió ENOTFOUND. La comprobación directa anterior sí ejecutó el compilador instalado. No es un error de tipos.
- Sin suites de tests por la instrucción previa del usuario. No se acredita todavía carga nativa con definiciones, uso desde la UI ni persistencia después de reinicio. No se reinició la sesión del usuario para este checkpoint.

## Pendiente y continuación exacta

1. Añadir editor y etiquetas de configuración solicitada/aplicada en la UI existente, con recarga explícita; completar definición de variantes y su conexión generalizada con fuentes/motores sin declarar soporte inexistente.
2. Revisar diagnóstico de motores: el estado global previo aún consulta el SDK QVAC; esta ampliación no acredita que todas las consultas existentes estén libres de inicialización de recursos.
3. Completar métricas de carga, TTFT, TPS y memoria con semántica de medición/estimación/no disponible, panel y persistencia apropiada.
4. Implementar perfiles reproducibles completos: definición declarativa no equivale todavía al perfil de experimento con motor/versión/dispositivo/herramientas.
5. Implementar proveedor LM Studio opcional sin sustituir el flujo de agentes ni exigir su instalación; comprobar documentación primaria actual antes de implementarlo.
6. Ejecutar compilación completa y comprobación agregada de tipos finales, validaciones funcionales pertinentes y actualizar evidencia. No se generó instalador en este checkpoint.

## Reversión y restricciones

Revertir únicamente las adiciones de este checkpoint en los cuatro archivos del host y el README. Preservar `model-definitions.v1.json` y evidencias; la versión anterior no consume ese registro. No cambiar biblioteca, pesos ni sesiones. Telemetría y envío de sesiones permanecen sin cambios, desactivados por la configuración existente. La configuración privada de RTX 2050 no se reemplaza ni se exporta en definiciones. Se mantienen las atribuciones MIT previas.
