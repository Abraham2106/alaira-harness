# Entrega local prioritaria — RC aplazado y OpenRouter real

El usuario aplaza RC para etapas posteriores. No se elimina WP1.5 ni se declara G1 original completa. Prioridad: base local, APIs y policy/auditoría local. El plugin remoto permanece opcional, sin montar y desactivado. Ejecución directa sin subagentes; todas las olas siguen en alcance.

## OpenRouter: evidencia real nueva

`W1-openrouter-live-2026-11-03.json` acredita autenticación HTTP200 y una respuesta real del modelo `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`. Catálogo oficial comprobado en esa ejecución: input/output gratuitos y contexto256000. La clave aportada entró por stdin sin eco, solo en memoria; no quedó en argv, YAML, evidencia ni repositorio.

La ejecución usó artefactos construidos de Cordis/Loader, LlmRuntime, el adaptador pi-ai real, DriverRegistry y ApiDrivers, más el mismo helper `exerciseModelDriverContract` usado por fixtures. Pasó discover/resolve/stream/finish, con salida no vacía y stop; duración3025ms, uso reportado26tokens entrada/31salida. Límite explícito96salida, tarifa0 y coste estimado permitido0, con vencimiento de política1hora. Un request precancelado fue rechazado; no se presenta como cancelación de una generación activa en el servidor del proveedor.

Prompt sintético mínimo, sin código, archivos ni sesiones personales. Sin pesos nuevos, sin GPU y sin cambios en permisos del usuario. La ruta usa servicios reales en composición YAML de prueba; todavía no demuestra el recorrido UI/Gateway/AgentLoop del producto ni tool calling live. No acredita DeepSeek oficial ni OpenCode. La hora JSON es UTC; fecha local de este checkpoint: 3nov2026, Costa Rica.

## Pendiente inmediato

Actualización posterior: `W1-openrouter-tools-2026-11-03.json` acredita una llamada real echo_probe con argumentos válidos y finish tool-calls (4982ms, sin ejecutar en ese paso). `W1-openrouter-cancel-2026-11-03.json` acredita cancelación de stream activo del cliente después del primer chunk (1244ms); no confirma detención de cómputo/billing en el proveedor.

`W1-openrouter-agent-2026-11-03.json` acredita AgentLoop real + herramienta local inocua + ToolPolicy + SQLite audit con OpenRouter real: dos requests, una ejecución echo_probe,4587ms, Agentidle; decisiones session-admission allow, echo_probe allow y outcome success. No archivos del usuario ni comandos. Credencial en memoria y toda composición/datos de sesión en directorio temporal eliminado al cerrar. La entrada del host usa un Peer owner real y una invocation de prueba; NO acredita Gateway/SessionController/UI del perfil web. Es un script de integración del harness, no una interacción con el chat visible en3080. Esta distinción se explicó explícitamente al usuario.

Pendiente inmediato: conectar configuración de tarifas/modelos a una ruta usable desde la app sin guardar credenciales en evidencias; verificar el recorrido UI/Gateway/SessionController del producto y despliegue local policy/audit. DeepSeek oficial y OpenCode no acreditados por OpenRouter. Verificar compilación integrada en la entrega pertinente; no repetir GPU ni suites aprobadas por cambios documentales. Mantener los criterios remotos explícitamente diferidos.

## Recorrido posterior por perfil web real

`W1-openrouter-web-2026-11-03.json` acredita `dsh web` soportado con home/workspace temporal, puerto loopback propio, credencial solo en entorno heredado del proceso y prompts sintéticos. Auth browser-cookie, rechazo401 anónimo, session/create, selectModel, prompt, projections/page mediante Gateway/SessionController reales; modelo cloud emitió y el host ejecutó echo_probe, apareció respuesta final y se comprobó SQLite: session-admission allow, echo_probe decision allow y outcome success. Duración5639ms;23records en historial; host terminó exit0 y se eliminó el home. No se prueba interacción de navegador con clics; no modificar la app3080 ni afirmar que ya tiene la clave/configuración cloud instaladas.

Se detectó un bundle viejo: el source/tscemit de SessionController tenía api-session/admit-prompt pero lib/index.js anterior no. Eso produjo denegaciones correctas de tools sin binding. Se regeneró SOLO ese bundle con la configuración host real y Typert; exit0,66,978s. Tras ello pasó el recorrido; no se debilitó ToolPolicy ni se concedió owner por fallback. Fallos sanitizados preservados en web-attempt2/3. El primer intento además usó restrict global: se corrigió a agent.ctx y se reforzó teardown; una eliminación inicial del temporal fallóEBUSY. No se acredita ese primer cleanup ni se ocultan sus residuales sintéticos. Revisión de procesos por la ruta temporal no halló host vivo; quedaron archivosSQLite del primer intento fuera del repo. Se preservan sin tocar datos ajenos.

La revisión automática tuvo un fallo técnicoBadRequest antes de un reintento; esa acción no se ejecutó. La misma revisión obligatoria aprobó el siguiente intento sin bypass.

Al cierre: UI con clics/configuración persistida para uso normal, inventario completo de tools locales, cobertura de audit y proveedores adicionales siguen pendientes. La prueba usa overlay temporal con clasificaciónecho explícita; no acredita todas las herramientas de la app ni G1completa. RC aplazado, G1original abierta. No se repite GPU/compilación global porque aquí solo se agregaron utilidades de prueba/documentación y se corrigió la frescura de un artefacto existente.

Integración: commit dc98928b17, árbol limpio, hooksnormales de traducción/lint/whitespace/vendor aprobados. SintaxisNode de ambos scripts y parbilingüe comprobados, scan de literales de credencial negativo en archivos cambiados. El lintacotado inicial no encontró archivos por sus patrones de exclusiónMJS; no se presentó como chequeo aprobado de esos scripts. Las validaciones funcionales anteriores son la evidencia de su ejecución. No se publicaron remotos ni guardaron claves. Todos los handles de pruebas/bundle/commit terminaron; la app del usuario3080 permanece separada.
