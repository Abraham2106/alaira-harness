# D2 — Motores y runtimes

Fecha: 2026-10-24.

Ollama se conecta únicamente mediante loopback. Detectar una instancia existente antes de instalar o iniciar; solo detener procesos creados por Alaira. El adaptador OpenAI compatible existente del Harness evita duplicar el transporte LLM. Los modelos que delegan a cloud no se aceptan como inferencia local. La capacidad de herramientas se comprueba por modelo.

QVAC utiliza `@qvac/sdk` 0.22.0, fijado en `.runtime/qvac/package.json` y su lock de npm; licencia declarada Apache-2.0. La instalación aislada evita introducir sus addons Bare en todo el grafo de dependencias de Harness. `QVAC_SDK_PATH` apunta al paquete gestionado. Las funciones se importan de su entrada publicada; el worker es propiedad del adaptador y se cierra al descargar el plugin.

Evidencia del 2026-10-24: instalación oficial completada (208 dependencias), import real de loadModel/completion/close/assessModelFit y `getSystemResources()` ejecutado correctamente con worker en Windows. Esto verifica arranque e inventario, no garantiza una arquitectura de modelo ni herramientas. La prueba de inferencia y adaptador se registra por separado.

La documentación actual requiere Vulkan >=1.4 en Windows incluso para CPU. No se cambian drivers automáticamente por esta integración.

Fuentes: [SDK JS/TS](https://docs.qvac.tether.io/sdk/js-ts-sdk/), [requisitos](https://docs.qvac.tether.io/sdk/system-requirements/), [generación y herramientas](https://docs.qvac.tether.io/sdk/ai-capabilities/text-generation/). API contrastada con los tipos publicados del paquete instalado.
