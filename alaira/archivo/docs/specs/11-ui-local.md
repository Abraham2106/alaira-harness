# 11 — UI local y estado de control

Estado: borrador de preparación; depende de G0/G1. No acredita implementación.

## 1. Objetivo
Conectar la UI existente con selección de `ModelDriver` (inferencia) y `AgentDriver` (agente CLI), mostrar estado de Remote Control y reservar un panel de linaje desactivado por flag.
La navegación y la selección deben nombrar el rol visible; no inferirlo solo del nombre del proveedor.
Un usuario debe poder saber qué backend ejecutará el siguiente mensaje antes de enviarlo.
Separar configuración de inferencia del control de una sesión CLI.

## 2. Estado actual (archivos/símbolos verificados)
- `packages/client/ui-settings-models/src/client/LocalModelsSection.tsx` y `LocalConfigurationPanel.tsx` cubren catálogo/configuración de motores.
- `local-models-api.ts` declara operaciones remotas para snapshots y acciones de modelos; `local-chat-controller.ts` coordina el chat.
- `packages/host/local-models/src/chat-residency.ts`: `ChatResidency.state/load/unload` y `ChatLoadState` ofrecen lectura de estado y operaciones explícitas.
- `packages/api/remote-access` tiene `RemoteAccessService`; Tailscale y el estado UI dedicado siguen pendientes según `00-estado-actual.md`.
- El catálogo de subagentes representa proveedores CLI, no motores de generación.

## 3. Alcance/exclusiones
Incluye UI y llamadas a seams ya existentes, estados vacíos/error/cargando, accesibilidad y copy localizado. Excluye cambios al loop, telemetría, autorización de Remote Control, instalación de motores y ejecución de CLIs en el navegador.
No introduce un almacén de sesiones, una API de control nueva ni capacidades de linaje.
La integración de remote control consume solo el estado permitido por su API host.
No incluir links de conexión remota que acepten tokens como query string.

## 4. Dependencias
G0 debe fijar los tipos de `ModelDriver`/`AgentDriver`; G1 debe integrar policy y Remote Control. La UI no debe anticipar nombres de campos que esos contratos no publiquen.
La entrega de ola1 y revisión de contratos 03/05 son prerequisites documentales y técnicos.
Confirmar los endpoints de estado antes de elegir la composición visual final.

## 5. Modelo/interfaces propuestas vs existentes
Existente: `ChatLoadState` expone `supported`, `state`, `canSend`, `error`, preferencias y selección. Propuesta: una vista discriminada por rol (`model` o `agent`) que no mezcle proveedores ni capacidades; campos solo tras revisión de los contratos 03/05. Estado Remote Control será `disabled | starting | connected | degraded | error`, sin token ni cabeceras.
La tarjeta de agente debe mostrar capacidad de ejecución y permiso, no `Load/Unload` de memoria del modelo.
`unknown` debe ser representable sin asignarle color o texto de éxito.
El estado `unsupported` es diferente de error de conexión.

## 6. Flujo/estados
La consulta de estado es pasiva: lista drivers registrados y lee estado disponible; nunca hace boot de motores. Cargar/descargar es una acción explícita del usuario. Mostrar `unknown` cuando no haya observación fiable; `ready` solo si el host lo confirma. El linaje solo se monta cuando `alaira.lineage.enabled` está explícitamente habilitado y permanece oculto con el valor por defecto `false`.
Deshabilitar botones mientras una transición está pendiente y reflejar cancelación/fallo del Host.
Cambiar de conversación vuelve a consultar estado y selección persistida, sin repetir carga.
Actualizar estado por acción explícita o suscripción existente, sin polling agresivo.
No mostrar una acción cuando solo el backend podría determinar si está permitida.

## 7. Seguridad/recursos
No renderizar ni persistir tokens, URLs con credenciales o entorno de procesos. Ocultar acciones no autorizadas según el host y mantener aprobaciones en el host. No consultar endpoints locales arbitrarios desde el cliente.
Mensajes de error se sanitizan antes de mostrarse y no incluyen argumentos del subprocess.
La capa de cliente no decide aprobación de acciones remotas.
Remote Control solo opera dentro de la conexión ya autenticada del cliente.

## 8. Persistencia/compatibilidad
La selección durable pertenece a la sesión y preferencias existentes del host; la UI no crea otro almacén. Añadir claves localizadas y tolerar estados desconocidos del servidor durante despliegues mixtos.
Mantener el comportamiento de chats remotos que no usan memoria local persistente.
No cambiar el formato durable de preferencias al añadir una etiqueta o indicador visual.
La UI mantiene compatibilidad con sesiones creadas antes del lane L7.

## 9. Fallos/cancelación/recuperación
Mostrar error accionable sin asumir que el motor se descargó. Una solicitud cancelada no cambia el estado a `unloaded` sin confirmación nativa. Refrescar desde Host al reabrir; nunca reintentar `load` automáticamente.
Si el estado del servicio RC pasa a `degraded`, conservar controles de desconexión disponibles y explicar que el estado es incierto.
Si falla una lectura, mostrar la última observación con marca temporal solo si el host la proporciona.
Al recuperar conexión, sustituir la vista stale por una consulta nueva.

## 10. Aceptación positiva/negativa
Positiva: distingue ModelDriver de AgentDriver; muestra estado RC sin secretos; consulta fría no inicializa procesos; Load/Unload solo por acción explícita; flag apagado no revela linaje. Negativa: no aparece `ready` con estado desconocido; no se envía chat si `canSend=false`; no se filtra token en errores.
Con servidor antiguo, ignorar campos opcionales nuevos y mantener acciones esenciales.
Las etiquetas de estado no deben depender del color para transmitir significado.

## 11. Verificación/rollback
Pruebas de UI con estados ready/loading/unknown/error, sin invocar motores reales; prueba negativa para el flag off y ausencia de secretos. Verificar localización y accesibilidad por los gates del repo al implementar. Rollback: revertir solo componentes/diccionarios del lane L7; conservar selección de sesión.
La prueba de consulta fría debe contar llamadas de inicialización y exigir cero.
Pruebas son futuras; este borrador no reporta resultados de ejecución.
La revisión de accesibilidad cubre teclado, foco tras error y nombres accesibles para acciones.
La revisión visual verifica pantallas estrechas y listas largas de proveedores.
