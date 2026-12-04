# Auditoría de entrega — base local

Estado: **no completa**. La siguiente tabla compara el objetivo original con evidencia actual, sin reducirlo al código ya escrito.

| Requisito | Evidencia actual | Pendiente o límite |
| --- | --- | --- |
| Definiciones versionadas/factory por fuente, formato, capacidades, motor y hardware | model-definitions/model-recipes/factory; GGUF y manifiestos Ollama; Ornith real y Nemotron en RTX2050 | QVAC conserva límites/controles soportados, sin afirmar adaptación nativa que no expone |
| Solicitado/aplicado, carga/generación y recarga | API/editores llama.cpp/QVAC/Ollama; readback nativo/contexto separado; unknown explícito | Revisión visual conectada no realizada; navegador recuperado en checkpoint21; QVAC y generación nativa no exponen readback completo |
| Contratos/diagnóstico pasivo | Registro motores, status sin boot, QVAC probe/Load/Unload CPU y candidato filtrado | No se afirma tool calling de QVAC ni GPU; LM positivo no observado |
| Métricas | Preparación común; carga nativa si disponible; TTFT observado; tokens/s efectivo; RAM/VRAM de alcance declarado; stop/max-tokens visibles | Decode llama.cpp observado por timings nativos en checkpoint19, separado de tasa efectiva; otros motores sin dato permanecen unknown; muestra corta no es benchmark |
| Guardar/restaurar/exportar perfiles sin secretos/rutas | llama.cpp y Ollama reales, manifest/versión/GPU/contexto/parámetros/tools; export sin paths; guard negativo y binding reinicio observados | Perfil nativo QVAC/LM con igual grado de verificación no implementado; no sustituir por preset solicitado |
| LM Studio opcional existente | SDK opcional, conexión local/manual, inventario, lifecycle propio, política GPU implementados; URL remota rechazada y ausencia real observada | Falta un backend LM Studio real para inferencia/GPU positiva; no instalar app sin autorización ni simular backend para certificarla |
| Offline, explícito Load/Unload, GPU, sin telemetría y licencias | Recorridos locales sin credenciales, preferencias autoLoadfalse, RTX2050 pin preservado; overlays telemetry/session-upload disabled; MIT conservada | Revisión final integrada del paquete/instalación debe mantener esas condiciones |
| Ornith añadido por usuario | Fuente oficial MIT, descarga/SHA, receta, llama.cpp RTX2050 híbrido, toolread/respuesta/perfil/Unload | Otros motores/variantes sin probar se rotulan como tales; no requisito de descargar toda familia |
| Compilación y documentación | Checks previos globales y paquetes individuales; TASK-PLAN/relevo/evidencias actualizados | Integración final55685 terminada: artifacts7/7,327artefactos y check2/2; incluye incremento nativo/captureSupported. Checkpoint20 añade exclusiones de registros privados verificadas sin cambios de código posteriores |

No hay evidencia para marcar el objetivo completo. Hay trabajo independiente de interfaz/diagnóstico/documentación/integración mientras se preservan las limitaciones de backends reales. La revisión externa React fue rechazada anteriormente por auto-review y no se eludió; el escaneo no sustituye a la revisión visual pendiente.

Actualización checkpoint21: Load SDK LM Studio integrado en métricas con confirmación de identidad; tipos/bundle locales y estado frío aprobados. El build global anterior precede al incremento. Work browser vuelve disponible; instancia aislada3082 iniciada y pendiente de acceso local normal para revisión visual conectada. No certificar LM positivo ni perfiles adicionales a partir de esta observación.

Actualización checkpoint22: revisión conectada de modelos/configuración/perfiles/métricas realizada con capturas y AX; HTTP export200/attachment/perfil exacto y anónimo401 observados. Guardado por clic no acreditado por fallos de automatización. Etiqueta carga SDK corregida. Integración67260 posterior a todos los cambios de código pasó artifacts7/7 y check2/2 exit0. QVAC/LM perfiles y LM positivo siguen pendientes; auditoría original no equivale a cierre.
