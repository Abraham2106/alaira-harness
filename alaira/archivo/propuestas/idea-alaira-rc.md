# Alaira RC — idea de control remoto

Fecha: 2026-11-02.
Estado: idea documentada; no implementada ni autorizada para desplegar servicios.

## Intención

Controlar Alaira Harness desde el navegador de un teléfono u otra computadora, manteniendo el modelo, las herramientas, los archivos y la ejecución en la PC que aloja Harness. La desconexión del teléfono no debe interrumpir por sí sola el trabajo ni provocar su repetición al reconectar.

El acceso remoto y la ubicación del modelo son independientes: con inferencia local, el modelo sigue ejecutándose en la PC; un proveedor cloud recibe el contexto que corresponda a sus solicitudes de inferencia. Telemetría y envío de sesiones siguen desactivados. Cualquier transporte remoto debe explicar qué datos procesa y quién puede leerlos.

## Primera versión propuesta

- Activación explícita desde la PC, desactivada por defecto.
- Acceso mediante red privada o túnel autenticado al servidor existente.
- Emparejamiento y revocación de dispositivos desde Alaira, sin una cuenta cloud obligatoria de Alaira.
- Navegador móvil como cliente inicial: consultar conversaciones, enviar instrucciones, seguir respuestas y atender aprobaciones.
- Acceso a sesiones y acciones según las capacidades concedidas al dispositivo.
- Recuperación del estado tras reconexión sin volver a ejecutar herramientas ni reenviar instrucciones automáticamente.
- La PC debe permanecer encendida y disponible. No se aceptan instrucciones remotamente mientras está apagada en esta primera versión.

## Arquitectura

```mermaid
flowchart LR
    A["Navegador del teléfono"] <-->|"Conexión privada autenticada"| B["Acceso remoto de Alaira"]
    B <--> C["Sesiones y permisos existentes"]
    C <--> D["Registro local"]
    C <--> E["Modelo y herramientas en la PC"]
```

Reutilizar el controlador de sesiones, RPC, streams, cursores, persistencia y checkpoints existentes. Extender autenticación, transporte y autorización mediante los puntos de extensión del Harness. No crear otro backend de conversaciones ni modificar los adaptadores de llama.cpp o QVAC para gestionar teléfonos.

El transporte no concede permisos por sí mismo. Estar dentro de una VPN o disponer de un enlace no debe convertir automáticamente al dispositivo en propietario con acceso completo. Las claves del proveedor permanecen en la PC; no se exponen los servidores de inferencia directamente al cliente remoto.

## Garantías y decisiones pendientes

| Tema | Requisito para la implementación |
| --- | --- |
| Admisión durable | Distinguir recibido, guardado e iniciado. No confirmar que está guardado antes de cruzar la barrera de persistencia correspondiente. |
| Finalización | Registrar el estado terminal de forma recuperable antes de presentarlo como final durable. |
| Deduplicación | Conservar la identidad de la instrucción entre reintentos; reservarla de forma serializada o atómica y recuperarla tras reinicio. Rechazar la misma identidad con contenido diferente. |
| Reconexión | Recuperar snapshot y eventos posteriores sin huecos; separar progreso transitorio de eventos persistentes. |
| Efectos inciertos | Conservar TOOL_OUTCOME_UNKNOWN cuando no se puede determinar el resultado; no repetir operaciones con efectos a ciegas. |
| Dispositivos | Definir emparejamiento, expiración, revocación efectiva de conexiones activas y autorización por sesión/capacidad. |
| Cancelación | Separar desconectar el teléfono, cerrar un stream y detener al agente. Solicitar cancelación no garantiza revertir efectos. |
| Proxy o túnel | Conservar las comprobaciones de origen, autenticación y autorización, y comprobar el transporte de streams y adjuntos. |
| Varios clientes | Definir arbitraje de instrucciones, aprobaciones y cancelaciones concurrentes; mostrar cambios hechos desde el otro dispositivo. |
| Actualizaciones | Definir compatibilidad con clientes antiguos y migraciones de datos, sin prometer rollback de formatos incompatibles. |

La revisión estática encontró que `prompt()` comprueba `requestId` antes de operaciones asíncronas y devuelve aceptación sin esperar explícitamente un flush en esa función. Son puntos que requieren seguir el flujo completo y demostrar su comportamiento; este documento no certifica durabilidad ni deduplicación concurrente actuales.

## Fuera de la primera versión

- Relay propio con almacenamiento y cola de instrucciones para una PC desconectada.
- Aplicación móvil nativa.
- Nueva base de datos, broker o plataforma de workflows sin demostrar una necesidad concreta.
- Control remoto del escritorio completo: Alaira RC controla el Harness, no es una herramienta de escritorio remoto general.
- Garantías de ejecución exactamente una vez para efectos arbitrarios.

Un relay que termina TLS puede leer los mensajes. Si más adelante se requiere ocultarle el contenido, habrá que diseñar cifrado de extremo a extremo, claves y recuperación. Si recibe trabajo con la PC apagada, necesitará almacenamiento durable, expiración y estados distintos para guardado en relay, entregado a PC y terminado.

## Ventajas y costes

Reutilizar el runtime evita duplicar sesiones, almacenamiento y coordinación de motores, y reduce los cambios que pueden entrar en conflicto con upstream. Un navegador móvil permite validar el flujo antes de mantener una aplicación adicional.

El acceso privado exige configurar conectividad y no permite trabajar con la PC apagada. La parte difícil no es dibujar el chat remoto: es mantener permisos, admisión, reintentos y recuperación coherentes ante fallos. Estas garantías deben demostrarse sobre el proceso compilado y el transporte elegido antes de presentar la función como lista para producción.

## Referencias y siguiente paso

La investigación de base y su matriz de fallos están en [Remote Control de producción y adaptación a Alaira](investigacion-remote-control-produccion-2026-11-02.md). La documentación oficial de [Claude Remote Control](https://code.claude.com/docs/en/remote-control) sirve como referencia de experiencia y responsabilidades, no como especificación de una infraestructura que Alaira deba copiar.

Cuando se autorice la implementación, convertir esta idea en tareas concretas, definir el contrato de admisión y dispositivos, seleccionar el transporte privado y demostrar el recorrido con dos clientes y reconexión. Guardar esta idea no inicia implementación, instalación ni despliegue alguno.
