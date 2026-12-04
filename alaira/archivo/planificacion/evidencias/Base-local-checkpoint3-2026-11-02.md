# Base local — checkpoint 3: perfiles y recorrido real

Objetivo en curso. Este incremento incorpora perfiles reproducibles para llama.cpp y comprueba el recorrido con Nemotron en la RTX 2050. No acredita aún los seis puntos del objetivo completo.

## Implementación

`execution-profiles.ts` valida perfiles portables V1 mediante una lista explícita de campos, mantiene publicación atómica y separa los vínculos privados por chat de las entradas exportables. El registro privado `execution-profiles.v1.json` queda ignorado por Git. Cada perfil contiene todos los hashes de shards, una variante GGUF concreta, versión/dispositivo del motor, contexto/caché aplicados, parámetros efectivos de la petición, nombres de herramientas y hash de sus esquemas. No contiene rutas de pesos, chats, credenciales, mensajes, instrucciones ni esquemas originales. Importación/exportación se limita a 16 KiB, incluido JSON con formato.

Los endpoints owner-only `/profiles`, `/profiles/save`, `/profiles/import`, `/profiles/restore` y `/profiles/detach` reutilizan la cola existente. Capturar requiere una petición de conversación completada con el perfil realmente aplicado. Restaurar descarga primero, resuelve los shards exactos registrados y exige que motor, GPU y valores nativos coincidan; no instala herramientas ni degrada motores. Si cambia la intención de memoria, el flujo pendiente rechaza continuar. La restricción por chat comprueba modelo, versión, dispositivo, parámetros y esquemas de herramientas antes de enviar las solicitudes posteriores. Desvincular elimina esa restricción sin alterar los defaults. La UI incorpora guardado, importación, exportación y restauración explícitos.

La observación real detectó que una petición auxiliar de título con el mismo sessionId reemplazaba las métricas principales. Se corrigió usando `GenerateOptions.purpose`: título y compactación no reemplazan las métricas de conversación ni participan en sus comprobaciones de perfil. El informe inicial se conserva en `.runtime/foundation-initial-observation.json`; no se presenta como una comprobación aprobada.

## Evidencia funcional actual

Resultado estructurado: [Base-local-observacion-2026-11-02.json](Base-local-observacion-2026-11-02.json). Los timestamps UTC del informe pertenecen al 3 de noviembre; la fecha local de Costa Rica seguía siendo 2 de noviembre.

Se usó una instancia separada en `127.0.0.1:3082`, con sus propias sesiones/configuración y referencias a pesos/motores ya instalados, sin copiar los pesos ni reanudar descargas. La instancia anterior en 3080 no se cerró ni se actualizó. La instancia separada se cerró después de descargar el modelo. El acceso utilizó `connection.authenticatedUrl` del propio Harness; no se desactivó la autenticación. El primer arranque chocó con el puerto existente; no se atribuyó a un defecto de código ni se detuvo ese servidor.

| Hecho observado | Resultado |
| --- | --- |
| Endpoint de perfiles sin autenticación | HTTP 401 |
| QVAC antes de acción explícita | available false, pending false, checked false |
| Modelo | Nemotron registrado, shards originales verificados por la factory |
| Contexto realmente aplicado | 65.536; caché q8_0 |
| GPU del perfil aplicado | NVIDIA GeForce RTX 2050, 4096 MiB |
| Preparación completa desde la acción Load | 51.650 ms |
| Preparación nativa reportada por el ciclo de vida | 28.530 ms; no incluye todo el trabajo de la factory |
| VRAM del dispositivo antes / cargado / tras Unload | 507 / 3315 / 498 MiB |
| Primera salida observada de la primera respuesta | 22.362 ms |
| Primera respuesta | 3 tokens; 22.594 ms; 0,133 tokens/s efectivos incluyendo cola/prompt/transporte |
| Perfil exportado | 1788 bytes; revisión automática del contenido sin rutas privadas ni campos de credenciales |
| Herramientas registradas | 32 nombres y hash del conjunto de esquemas |
| Importación del mismo perfil | Idempotente, conserva identidad |
| Restauración | Completa y vuelve a cargar el modelo; comprobación activa antes de la siguiente petición |
| Segunda respuesta con el perfil restaurado | Completada; primera salida 22.161 ms; 0,134 tokens/s efectivos |
| Estado final | unloaded, canSend false, sin error de limpieza |

Estas son mediciones nuevas con 65.536 de contexto y máximo de salida 8.192; no se reutilizan las cifras antiguas obtenidas con 16.384. La VRAM es la del dispositivo completo, no una atribución exacta al modelo. La tasa efectiva no representa velocidad pura de decodificación. Que coincidan parámetros y esquemas no garantiza respuestas deterministas ni implementaciones de herramientas idénticas. Las 32 herramientas fueron ofrecidas; no se ejecutaron todas para esta comprobación.

## Compilación y límites

Tipos directos de host y UI aprobados; bundles de ambos paquetes generados. React Doctor changed terminó con exit 0 y 100/100 sobre cuatro archivos, sin garantizar cobertura de todos los archivos nuevos sin seguimiento Git. git check-ignore confirma que el registro privado no se incorpora al repositorio. Después de la corrección de llamadas auxiliares se recompiló el host antes de repetir el recorrido. No se ejecutaron suites de tests. Compilación global y tipos agregados quedan pendientes de la entrega integrada. La interfaz está compilada, pero no se acredita clic de descarga ni revisión visual en navegador, cuya automatización estaba deshabilitada por Work. No se generó instalador.

El recorrido cubre llama.cpp/Nemotron, no perfiles nativos Ollama/QVAC, cambios rápidos en todos sus casos, persistencia de vínculos tras reinicio ni rechazo funcional de cada importación inválida. La captura/restauración de perfiles para otros motores y la generalización de parámetros/variantes/fuentes siguen pendientes. El proveedor opcional LM Studio no está implementado: se consultaron sus APIs oficiales de inventario/carga/descarga y OpenAI compatibility, cuya API REST no documenta selección de una GPU específica; preservar la política RTX 2050 requiere resolverlo antes de prometer esa capacidad.

## Continuación y reversión

Continuar por contratos y configuración por motor, métricas nativas donde estén disponibles e integración LM Studio opcional, manteniendo el flujo de agentes existente. Validar la persistencia y ejecutar build:artifacts seguido de build:check sobre el estado final. Preservar evidencia de lo implementado y de lo no validado. La reversión se limita a las adiciones de este objetivo en los dos paquetes y la regla nueva de Git; conservar registros, modelos y sesiones. La configuración de telemetría y envío de sesiones permanece desactivada y no fue modificada.
