# Base local — checkpoint 2

Objetivo aún en curso. Se conserva el alcance de los seis puntos; este incremento no acredita cierre ni actualización de la app que ya estaba abierta.

## Implementación

- Editor en la sección existente de modelos locales, mediante `LocalConfigurationPanel.tsx`, recursos y diccionarios EN/ZH del paquete. Separa parámetros de carga/generación, valores planificados/aplicados y recarga explícita. Vaciar campos restaura los defaults automáticos para ese modelo en todos los chats. El editor sólo recibe una respuesta cuyo modelo coincide con la selección visible.
- `/chat/configuration/save` valida el borrador y su planificación GGUF antes de publicar el registro; una precisión de caché incompatible no reemplaza la configuración previa. `/chat/reload` descarga primero y comprueba que la selección no cambió antes de cargar. Ambos controles reutilizan la serialización existente.
- Consultar el estado general ya no importa el SDK QVAC, arranca sus workers ni invoca su fitter. QVAC aparece sin comprobar hasta una acción explícita `/engine/probe`, con botón y etiqueta; Load y la evaluación nativa explícita conservan su propia inicialización. Las acciones de motor requieren propietario local.
- Nuevo `local-metrics.ts`: observa el stream existente para solicitudes locales sin cambiarlo ni guardar mensajes, herramientas o resultados. Registra primera salida no vacía de texto/razonamiento/tool calling, tokens reportados por proveedor, intervalo completo y estado. Resúmenes limitados por `metricsMaxRequests` (128 por defecto) y sin persistencia.
- `/chat/metrics` consulta carga nativa llama.cpp y memoria. RAM del sistema, RSS del host y VRAM total del dispositivo NVIDIA elegido se distinguen. No se atribuye la VRAM del dispositivo a un modelo individual. Ausencia de instrumentación produce null, nunca cero. Muestreo coalescido con `metricsSampleMs` (2500 por defecto), sin timer de fondo.
- Panel de rendimiento plegable; sólo mantiene su sondeo mientras está abierto. TTFT se rotula observado; tokens/s es rendimiento efectivo de la solicitud completa, incluyendo cola/prompt/transporte, no velocidad nativa de decodificación. Datos ausentes usan un guion. Los perfiles guardados de experimentos y proveedor LM Studio continúan pendientes.

## Comprobaciones y límites

- Tipos directos de `packages/client/ui-settings-models/tsconfig.json`: exit 0.
- Tipos directos de `packages/host/local-models/tsconfig.json`: exit 0, incluida la validación del borrador antes de guardar.
- Bundle cliente con tsdown: exit 0, 348,54 kB de client.js; bundle host también generado. Compilación global y comprobación agregada se ejecutarán sobre la entrega integrada.
- Modern Web Guidance: búsqueda y lectura de la guía `forms`; se usaron etiquetas visibles, fieldsets, restricciones nativas y envío explícito. No se actualizó ninguna skill del usuario.
- React Doctor `--verbose --scope changed`, ejecutado desde el paquete UI: exit 0, 100/100, cuatro archivos escaneados, sin hallazgos. Ese alcance no demuestra revisión de todos los archivos nuevos sin seguimiento Git.
- Sin suites de tests por instrucción del usuario. No se declara validación funcional del modelo nuevo, del formulario en navegador, de persistencia o de la recarga. No se reinició el servidor del usuario ni se generó instalador. La automatización visual había sido deshabilitada por Work; no se sustituyó por herramientas alternativas.
- Las referencias `shared/privacy-policy.md` y `shared/visual-verification.md` de Web App UI no están en las ubicaciones relativas esperadas. No se enviaron capturas ni archivos del proyecto a servicios de diseño. No se ejecutaron los scripts opcionales de smoke/state-coverage, para respetar la instrucción de evitar tests adicionales; el límite visual sigue explícito.

## Siguiente trabajo

Completar perfiles reproducibles con exportación sanitizada, restauración y herramientas; ampliar definiciones/variantes/fuentes y resolución por motor sin compatibilidad supuesta; integrar proveedor LM Studio opcional con documentación primaria actual. Después realizar compilación completa, tipos agregados y validación funcional de todos los puntos. Native load timing para Ollama/QVAC y velocidad pura de decodificación permanecen no disponibles en el panel actual; no presentarlos como métricas implementadas para esos motores.

## Reversión

Conservar definiciones, biblioteca, sesiones y pesos; revertir sólo las adiciones de este objetivo en los dos paquetes. No exportar el home privado, rutas ni credenciales. Telemetría y envíos de sesiones siguen desactivados por la configuración existente, sin cambios en este incremento. El muestreo no modifica la selección de GPU ni la política privada fijada a RTX 2050.
