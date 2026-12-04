# WP07 — Activación y proveedor local

Implementación del 2026-10-24. La aplicación reutiliza el proveedor `llm-pi-ai` para Ollama y registra un adaptador nativo para QVAC. La inferencia y cancelación QVAC se comprobaron con TinyStories de aproximadamente 1,2 MB, preparado por el coordinador como artefacto técnico; no se descargaron modelos de uso general. TinyStories no acredita instrucciones ni uso de herramientas.

## Ollama

`packages/host/local-models/src/activation.ts` consulta exclusivamente `http://127.0.0.1:11434/api/show`, rechaza rutas cloud y modelos que no declaran completion y tools, configura la ruta `alaira-ollama` mediante los ajustes existentes y guarda la selección predeterminada. La cabecera `Bearer ollama` es un valor público requerido por algunos clientes compatibles, ignorado por Ollama local; no requiere cuenta ni API key del usuario. El contexto se limita a 4096 tokens o al máximo menor informado por el motor. Se conservan los modelos anteriores de la ruta para poder reanudar conversaciones y no se reescriben las selecciones de sesiones existentes.

El transporte existente conserva streaming, cancelación, captura de generación y herramientas. La activación se rechaza cuando el modelo carece de herramientas, porque el Harness actual expone herramientas en su flujo de agente y no declara una capacidad que permita retirarlas del prompt para un modelo específico.

## QVAC

`packages/host/local-models/src/qvac-adapter.ts` carga el SDK 0.22 desde `QVAC_SDK_PATH`, que apunta al directorio instalado de `@qvac/sdk`. El propietario de la biblioteca suministra modelos y verifica el archivo y su hash antes de cargarlo. Se utiliza exclusivamente la ruta local del GGUF. Cada operación carga el modelo, consume eventos de texto, razonamiento y herramientas, y descarga el modelo en finally. Las operaciones se serializan para evitar cargar varios modelos simultáneamente. El contexto es 4096, el dispositivo CPU explícito y el ajuste de memoria usa `modelFitPolicy: refuse`. La selección automática de GPU produjo una negativa del estimador en este equipo mixto; la selección CPU pasó sin desactivar esa protección.

La cancelación se transmite por requestId durante carga y generación. El adaptador no ejecuta herramientas: entrega los llamados estructurados a Harness y transforma los resultados del historial para QVAC. Imágenes, secuencias stop y overrides de razonamiento se rechazan explícitamente. No se activa caché KV ni descargas del SDK.

## Evidencia

- `node node_modules/vitest/vitest.mjs run packages/host/local-models/tests/activation.spec.ts packages/host/local-models/tests/qvac-adapter.spec.ts packages/llm/llm-pi-ai/tests/alaira-local.spec.ts`: 8 pruebas aprobadas; verifican activación, negativa cloud/capacidades, transmisión de herramientas, cierre y cancelación. Los dobles están explícitos y la prueba Ollama recorre el protocolo real pi-ai contra un servidor HTTP local de prueba, confirmando la cabecera pública sin credenciales del usuario.
- `QVAC_SDK_PATH=<runtime administrado> node --import tsx/esm ../.runtime/qvac-adapter-smoke.mjs`: inferencia nativa del adaptador aprobada, 12 deltas de texto, final max-tokens; segunda operación cancelada con AbortController y cierre del worker aprobado. No acredita herramientas nativas porque el modelo diminuto no fue entrenado para ello.
- `node node_modules/typescript/bin/tsc -b packages/host/local-models/tsconfig.json --pretty false`: aprobado después de los cambios de producción.
- Primer intento de Vitest en sandbox falló con EPERM al renombrar su caché temporal; repetir con la elevación limitada correspondiente aprobó las pruebas.

## Fuentes primarias comprobadas

- [Compatibilidad OpenAI de Ollama](https://docs.ollama.com/api/openai-compatibility)
- [SDK JS/TS de QVAC](https://docs.qvac.tether.io/sdk/js-ts-sdk/)
- [Generación y eventos de QVAC](https://docs.qvac.tether.io/sdk/ai-capabilities/text-generation/)
- Tipos y validadores reales de `@qvac/sdk@0.22.0` y `@qvac/inference` en el runtime administrado local.

## Continuación

Integrar y verificar composición real del perfil mediante Loader; ejecutar descarga/selección/inferencia con un modelo de instrucciones elegido cuando existan esos pesos locales. No presentar el éxito de TinyStories como prueba de calidad ni de herramientas de un modelo de uso general. EXE pausado; telemetría y envío de sesiones apagados.
