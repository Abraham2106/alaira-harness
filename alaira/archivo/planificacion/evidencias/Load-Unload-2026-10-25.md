# Load/Unload explícito por chat — verificación en curso

La Parte 1 añade controles junto al selector de modelo de Harness. La carga automática al abrir un chat es una preferencia persistente desactivada por defecto. Unload conserva la selección del chat, bloquea enviar y espera la salida del proceso nativo. El límite residente por defecto es un modelo; el ajuste permite dos mediante instancias nativas separadas y expulsión serializada. No se afirma que dos modelos grandes quepan en la RTX de 4 GB.

La admisión del servidor comprueba el estado nativo antes de ejecutar una petición local; el bloqueo del editor es una ayuda adicional. «Cargado, en reposo» permite enviar para reactivar el modelo y conserva Unload. La UI consulta estados reales y descarta respuestas que pertenezcan a otro modelo o chat. Los controles de memoria están restringidos al propietario local autenticado. Los proveedores remotos conservan su comportamiento.

## Evidencia obtenida

La primera ejecución real con contexto 65.536 y salida máxima 8.192 comprobó Load, suspensión, reactivación al enviar un mensaje y Unload de Nemotron Q4_K_M en la RTX 2050. Load tardó 34.979 ms; VRAM de referencia 105 MiB y cargado 2.918 MiB; después de Unload volvió a 105 MiB, una reducción de 2.813 MiB. El mensaje de reactivación terminó correctamente. Estos valores corresponden a esa ejecución y a su estado de memoria, no son los resultados históricos de contexto 16K.

La misma ejecución falló al cambiar al pequeño GGUF de referencia: sus dimensiones no admiten caché Q8 (`n_embd_head_k=8`). Se añadió recuperación específica a F16 para ese error nativo; no se ocultan fallos de arquitectura o memoria ni se cambia de GPU. La repetición completa pasó Load/Unload, suspensión/reactivación por mensaje, cambio al segundo chat/modelo, fallo de carga de un GGUF inválido y reintento correcto. En esta repetición Load tardó 33.317 ms y la reducción de VRAM fue 2.819 MiB. Las sesiones de prueba y cada estado nativo están en el JSON de aceptación.

Pruebas enfocadas anteriores: backend 54 casos en tres archivos; UI 8 casos finales y suites relacionadas. Tras las correcciones de revisión, 22 casos entre políticas de memoria y UI pasaron. Las correcciones cubren órdenes antiguas de Unload después de Load, selección durable inicial, publicación fallida de preferencias, suspensión sin reactivación al abrir con automatización apagada y consulta de selección mediante su proyección propietaria. Los controles se disponen también al desmontar su plugin para no dejar el editor bloqueado sin botón Load.

La compilación completa inicial pasó 7/7 etapas; después se recompilaron los paquetes afectados por las correcciones. Faltan la compilación completa y comprobación agregada definitivas posteriores al último cambio. No se generó otro instalador.

## Limitaciones actuales

La validación visual está pendiente: el intento de navegador automatizado devolvió que el acceso local está deshabilitado en Work. No se declara captura nueva. Ollama y QVAC todavía no tienen acreditado este flujo explícito; corresponden a las pruebas e integración de la Parte 2. La validación de estabilidad del contexto y los valores seguros de la Parte 3 no se considera completada por un mensaje corto.

Los logs de esta etapa están en `.runtime/explicit-load-build.log`, `.runtime/explicit-revision-tsc.log`, `.runtime/explicit-revision-tests.log` y `.runtime/explicit-chat-live.log`. El script reproducible es `.runtime/Test-Alaira-Explicit-Chat.mjs`; el JSON de aceptación conserva tanto los casos completados como el fallo de la ejecución correspondiente. El archivo sólo contiene sesiones artificiales de prueba.

Telemetría y envío de sesiones permanecen desactivados. Se preserva la atribución MIT de DeepSeek Harness. El orden restante sigue siendo cerrar Parte 1, medir Parte 3, completar Parte 2 y producir Parte 4.
