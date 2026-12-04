# WP1.3 / WP1.5 — Autoridad temporal por sesión y revocación

Fecha: 2026-11-03. Implementación directa del principal sobre `7d7628176a`, sin nuevos agentes ni modificación de lanes L4/L5. Incremento parcial; G1 y el objetivo completo olas0–4 permanecen abiertos.

## Implementación

- ToolPolicy registra proveedores host-only por kind no-owner. El proveedor resuelve la invocation auténtica y devuelve actor opaco, origen remoto/evaluación, señal de revocación, comprobación síncrona de vigencia y autorización asíncrona de permisos/confinamiento por llamada. No existe setter RPC de origen ni fallback local.
- RC solo emite la autorización si reconoce el objeto Peer exacto creado por su carrier, grant explícito session/prompt y credencial actual. Un principal con el mismo node, creado fuera del carrier, no es suficiente.
- Binding actor/origen se escribe serializado en auditoría antes del Inbox. Un actor diferente no reemplaza el dueño de un chat; la transferencia aprobada queda pendiente. Renovar el mismo actor sustituye la autorización efímera y deja inválidos los permisos anteriores. Reiniciar/remontar no restaura permisos ejecutables a partir del audit.
- Matriz lógica: no-local admin denegado; evaluación process/network denegados; remoto workspace-write/process/network exige aprobación explícita. Read-only y writes de evaluación también requieren autorización real del proveedor; clasificar una tool no demuestra confinamiento.
- La política upstream `never` rechaza las peticiones de aprobación. Se conserva esa denegación; no se sustituye por auto-aprobación ni se eleva el preset. Con ask se espera una respuesta real, se correlaciona el audit y se revalida después.
- Permisos, vigencia y argumentos se comprueban antes de ejecutar. Retirar el proveedor/política o revocar el permiso cancela approvals y señales de herramientas. La revocación pide cancelación al Agent existente; un hook agent/request impide nuevas solicitudes no-locales sin autorización vigente. No se modifica agent-loop ni el protocolo de modelo.
- Rotar token revoca las autorizaciones anteriores; rotaciones simultáneas se rechazan. Desactivar durante una escritura de credencial espera su fin e impide que reactive el listener. No se devuelve secreto por la nueva API.
- RC continúa denegando TODAS las tools de producción mientras falta el proveedor de confinamiento nativo. La admisión de prompt sí está conectada; no se concede owner para hacerla funcionar.

## Comprobaciones ejecutadas

- Última suite Policy: 25/25 exit0, 5,71 s; contiene los diez casos previos y autorización no-local, approval ask/never, revalidación, cancelación de espera/body, retirada de proveedor y de política, recuperación sin lease, matriz remoto/evaluación, competencia entre actores y contención de fallo de cancelación.
- Suite HTTP carrier: 10/10 exit0, dentro de la ejecución final conjunta de 33 casos previa al hook de generación; agrega sesión emitida por Peer del carrier, rechazo de un Peer externo con igual principal y revocación durante escritura de credencial. No se cambió el carrier después de esa suite, salvo imports de tipos.
- El caso de AgentLoop real usa un adaptador LLM SINTÉTICO: revocar abortó su señal, cerró su generador, alcanzó idle y bloqueó una nueva solicitud. No es evidencia de cancelación con llama.cpp/GPU/Tailscale reales. La prueba aislada pasó y forma parte de los 25 casos finales.
- La composición Policy YAML/Loader previamente ejecutada en este incremento pasó 1/1. En total: 36 casos distintos comprobados entre Policy25, carrier10 y Loader1, con los límites de versiones indicados arriba.
- Tipos de ambos paquetes pasaron. Se comprobó además un programa TypeScript focalizado de los dos fixtures contra los mismos project references del agregado host: inicialmente faltaban imports explícitos del dueño del evento api-session/admit-prompt; se agregaron sin casts ni debilitamiento de tipos y el programa pasó.
- Un primer test asumía que never llegaría al aprobador: la implementación upstream lo rechaza antes del waterfall. Se corrigió la expectativa, conservando el rechazo y agregando el caso ask que espera respuesta. El fixture de generación necesitó incluir el primer yield en su try/finally para observar correctamente cancelación en esa ventana; no se redujo la exigencia de quiescencia del test.
- Installs pnpm offline: sin descargas ni scripts, solo enlaces/declaraciones de dependencias existentes. No cuentas, pesos, modelos, GPU o conectividad tailnet nuevos.
- Bundles finales Policy/RC pasados, importación Node del método público y defaults disabled comprobados. Catálogo127/3 al incorporar la API y comprobación final127/0; tres pares bilingües consistentes. Tipos finales de paquetes y programa focalizado, lint y diff whitespace pasados. No build:artifacts/build:check global de G1; tampoco prueba native/GPU repetida por este cambio.

## Límites y siguiente acción

1. Proveedor nativo que compruebe/enforce alcance de filesystem, procesos y red por operación; evaluación y descendientes, sin heredar full-access. fs-sandbox actual restringe escrituras, no demuestra lectura o red confinadas.
2. RPC de producto con Gateway/SessionController real, UI/streams/handoff y transferencia explícita de chats. El fixture HTTP usa un adaptador de invocación de prueba y Peer real del carrier, no un Gateway de producto.
3. Revocar actualmente solicita cancelación al Agent; el cierre RC espera sus solicitudes/Peers/escritura de credencial pero todavía no incluye una barrera explícita de quiescencia de todos los Agents de fondo. La prueba sí espera Agent.whenIdle para comprobar el caso cubierto. Completar la barrera y medirla con el driver nativo, sin afirmar que ya está implementada.
4. Auditoría de todas las denegaciones/lifecycle, política de retención/mantenimiento y verificación de seguridad; tailnet existente y cloud real si están disponibles, sin cuentas nuevas. CLI Tailscale continúa ausente según el checkpoint previo; no simular red.
5. Despliegue opt-in completo y build:artifacts/build:check de puerta G1. No se acredita G1 con la matriz sintética ni con los checks locales; olas2–4 siguen completas en alcance.

Sin nuevo SessionEvent, migración, telemetría ni envío de sesiones. Atribución upstream preservada. Rollback: retirar solo esta integración y mantener el carrier apagado, preservando DB audit, homes/sesiones, pesos y cambios ajenos; conservar la denegación no-local ante ausencia de proveedor.
