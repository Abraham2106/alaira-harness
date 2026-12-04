# WP1.5 — Carrier directo Tailscale: implementación parcial

Fecha: 2026-11-03. Responsable: agente principal, ejecución directa sin workers. Base: `b61ffe70dd`. Este checkpoint no cierra WP1.5 ni G1.

Integración: commit `7d7628176a`, árbol limpio. Hooks normales aprobados: traducciones staged, lint, whitespace, catálogo de proveedores pi-ai y vendor manifest. Ningún handle de build/check/test/commit propio pendiente. No se publicó remoto.

## Implementado

- Nuevo plugin opcional `deepseek-harness/packages/alaira/remote-control`, ausente de perfiles distribuidos y apagado por defecto. No se instaló Tailscale ni se crearon cuentas.
- Listener HTTP separado; IPv4 exacta confirmada por `tailscale status --json`, estado Running e interfaz TUN. El rango 100.64.0.0/10 por sí solo no acredita pertenencia local. Readback de dirección/puerto tras bind. IPv6 pendiente, sin fallback LAN/loopback/wildcard.
- Identidad mediante `tailscale whois --json` sobre `socket.remoteAddress`, StableID y asignación exacta /32; headers de identidad no participan. Exige proveedor de subprocess local, no SSH/remoto. Consulta con cancelación, deadline, salida acotada y confirmación de terminación del rango gestionado.
- Token propio aleatorio de 256 bits, namespace de credencial reservado, comparación de hash constante, TTL monotónico, rotación y revocación. La credencial se escribe mediante el proveedor del host y no se devuelve por RPC/estado/auditoría. El valor retenido en el almacén queda inválido al terminar la instancia; se rota antes de escuchar de nuevo.
- Límite global de intentos/minuto, conexiones y consultas concurrentes, headers/request timeout y cuerpo máximo. Rechaza Origin de navegador y Host distinto del socket publicado. Carrier actual para HTTP nativo unario; UI y WebSocket pendientes.
- Reutiliza `connection.createSharedFetchHandler`, Peer real no-owner y `RemoteAccessService`, con nodos/sesiones/endpoints exactos y sin grants globales. Export aditivo `bridgeNodeHttp` reutiliza el bridge existente; no sustituye la autenticación del navegador.
- Auditoría de admisión de nodo await/commit antes de dispatch, con actor opaco y sin token, cuerpo, ruta personal ni StableID crudo. Caída de auditoría impide dispatch. El plugin depende de ToolPolicy; su rechazo vigente a prompts no-owner se conserva. No se habilitó una ruta de herramientas remotas sin política.
- Revocar cierra listener/sockets, cancela Peers y espera solicitudes propias. Fallos de teardown se agregan tras esperar los demás recursos; no se presentan como cierre exitoso.

## Evidencia ejecutada

- Suite focalizada: 10 casos pasados (dos archivos), 9,05 s. Cuatro casos consultan el límite CLI con respuestas sintéticas; seis prueban HTTP real en loopback, Connection/Peer, RemoteAccess, ToolPolicy y SQLite real. El montaje del carrier se realiza mediante YAML/Loader.
- Casos: apagado sin probes/credencial/listener; identidad asignada y rechazo de prefijos amplios/nodos inconsistentes; salida truncada, exit no-cero, rango no terminado y cancelación; Peer no-owner, grants por sesión sin global y headers suplantados; token/Origin/body inválidos; rotación/revocación; rate limit; nodo no listado; error de audit antes de RPC; expiración que cierra el listener sin otra petición.
- Las respuestas CLI y el almacén de credenciales del fixture son sintéticos explícitos. El interceptor de prueba aplica el RemoteAccess real; no constituye validación extremo a extremo del Gateway de producto ni de Tailscale real.
- `tsc -b packages/alaira/remote-control/tsconfig.json`: exit0, incluida la versión posterior del cierre agregado.
- Bundles del nuevo paquete y Host Connection generados; importación Node del artefacto RC, defaults disabled y export HTTP comprobados. Montaje/disposición del proveedor local construido confirmó que el guard instanceof funciona con la vista Cordis real.
- Catálogo Cordis: 127 artefactos calculados, tres escritos; cuatro pares bilingües registrados y comprobados. Lint focalizado y diff whitespace finales pasados. Agregado host `tsc -p tsconfig.host.json` terminó exit0 (handle49309), incluyendo los tests nuevos; la compilación de paquete posterior al último ajuste de teardown también pasó. Las seis regresiones HTTP posteriores a ese ajuste pasaron en 10,68 s. No se acreditan builds globales de puerta G1 por estos checks.
- Primer intento Vitest dentro del sandbox falló con EPERM al renombrar la caché Vite: no hubo casos ejecutados. Reintento con revisión automática y permisos host acotados permitió sockets/caché locales. Un fallo posterior de fixture por leer origin antes del bind se corrigió esperando readback; no se modificó la autenticación para pasar pruebas.
- `Get-Command tailscale` no encontró ejecutable; `Test-Path 'C:/Program Files/Tailscale/tailscale.exe'` devolvió False. Sin CLI/interfaz/segundo peer no se acredita conectividad remota.

## Pendiente y siguiente paso

Actualización final de credenciales: cada solicitud re-resuelve el valor mediante CredentialProvider; un cambio externo rechaza el token previo antes de consultar identidad o despachar RPC. Se añadió ese caso: siete regresiones HTTP finales pasadas en 8,65 s; sumadas a los cuatro casos CLI ya aprobados son once casos distintos. Tipos del paquete, lint, bundle y pares finales pasaron tras este incremento. El agregado host exit0 anterior precede a esta lectura y al nuevo caso; no se vuelve a atribuir como build global de la última versión. No cambió el contrato público, y el build:artifacts/build:check de G1 sigue pendiente para la integración completa.

1. Integrar admisión remota de sesión con autoridad derivada del carrier y revalidación de TTL/revocación antes de herramientas. No convertir ausencia de identidad en local.
2. Matriz de permisos y aprobación real de herramientas peligrosas; UI/handoff y streams; confinamiento y descendientes; cobertura completa de denegaciones, efectos y lifecycle en audit. No elevar RemoteControl a owner para resolverlo.
3. Validación de producto con Gateway real y un tailnet existente, sin abrir router/Serve/Funnel ni crear cuenta. Mantener pruebas locales separadas de esta evidencia.
4. Despliegue opt-in y composición completa de policy/auditoría/RC, y builds de puerta G1 cuando sus requisitos estén satisfechos. Olas2–4 permanecen en alcance.

Telemetría y envío de sesiones siguen apagados. No se iniciaron modelos, no se consumió GPU y no se descargaron pesos. No se editaron lanes ajenos L4/L5. Atribución MIT upstream preservada.

## Fuentes y rollback

Semántica contrastada con documentación oficial [Tailscale CLI](https://tailscale.com/docs/reference/tailscale-cli), [WhoIsResponse](https://github.com/tailscale/tailscale/blob/main/client/tailscale/apitype/apitype.go) y [Status](https://github.com/tailscale/tailscale/blob/main/ipn/ipnstate/ipnstate.go). No se copiaron implementaciones ni credenciales.

Rollback: mantener el plugin sin montar o desactivarlo y esperar su disposición; revertir únicamente el nuevo paquete, export aditivo y registros/documentación de este incremento. Preservar credenciales personales, audit DB, sesiones, pesos y trabajo ajeno. Ningún cambio de SessionEvent ni migración de persistencia se introdujo.
