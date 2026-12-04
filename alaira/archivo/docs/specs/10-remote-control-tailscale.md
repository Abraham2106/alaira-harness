# 10 — Remote Control por Tailscale

Estado: carrier y leases de prompt opt-in implementados; sin perfil distribuido, confinamiento nativo ni validación tailnet. G1 no acreditada.

## 1. Objetivo

Permitir control remoto solo en una IP concreta de Tailscale con token propio y ACL explícita.
Exigir aprobación y auditoría para tools peligrosas; restringir rutas y sesiones al peer autorizado.
Mantener todos los servicios no publicados en interfaces LAN/WAN y no fingir una red validada.

## 2. Estado actual con archivos/símbolos verificados

Actualización directa sobre 7d7628176a: packages/alaira/remote-control verifica IP/StableID por CLI local, token propio/TTL y ACL exacta; su proveedor SessionAdmission solo admite Peers propios y token actual. Rotar/revocar invalida permisos, cancela señales y solicita cancelación al Agent. Tools se deniegan sin confinamiento. Policy25/carrier10/Loader1 y tipos/artefactos locales comprobados; no Gateway de producto ni red Tailscale real. Falta barrera de quiescencia de Agents de fondo en revoke, además de OS/UI/streams/audit completo. Ver Checkpoint-W1-authority-2026-11-03.md y el checkpoint de carrier anterior. Referencias siguientes son históricas.

Inspección directa 2026-11-03: HEAD `2b6f6945ab`, WP-0.1 parcial con status tracked/untracked pendientes.
`deepseek-harness/packages/host/webserver/src/index.ts` rechaza wildcard y enlaza host/puerto configurados.
`deepseek-harness/packages/api/gateway` da RPC/streams; `deepseek-harness/packages/api/remote-access` contiene `RemoteAccessService` con RBAC.
`deepseek-harness/packages/client/connection` intercambia token de proceso por cookie, según diagnóstico 00.
Una búsqueda actual de `tailscale|tailnet|tailscale0` en `deepseek-harness/packages` y `propuestas/` no encontró integración; CLI/IP local deben confirmarse antes de probar conectividad.
WP-1.5 está `in_progress` en TASK-PLAN; token/ACL/auditoría integrados no constan.

## 3. Alcance y exclusiones

Incluye bind a IP exacta configurada, token dedicado, ACL de peers, expiración/revocación y approvals remotos.
Excluye abrir puertos router, relay público, exponer administración a LAN o reutilizar credencial personal.
Si no hay IP de Tailscale concreta y comprobable, mantener Remote Control apagado.

## 4. Dependencias

Depende de 03/04, policy 07, auditoría 08 y threat model 09.
L5 owns `api/gateway`, `api/remote-access`, `host/webserver`; coordinar con lane activa.
UI de estado 11 depende del contrato; no debe iniciar servicio por solo mostrar estado.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: configuración de bind a dirección literal, gateway y autorización RBAC de peers.
Propuesta: `RemoteControlConfig` con enabled=false, bindAddress IPv4/IPv6, token principal y ACL por peer.
Propuesta: token dedicado rotatable en almacén seguro existente del host, sesión corta y revocación explícita.
Propuesta: cada petición incluye identidad peer autenticada y permisos; cliente no puede declararse owner.
Propuesta: aprobación remota de acción peligrosa con resumen, nonce, caducidad y audit id correlacionado.

## 6. Flujo y estados

Estado apagado por defecto; al activar, resolver IP Tailscale exacta desde fuente local confirmada.
Bind explícito; leer back socket real y confirmar host/puerto; error cierra listener.
Handshake autentica token, valida ACL y vincula peer/session; scope de cada tool vuelve a evaluarse.
Acción peligrosa crea approval y espera decisión única; resultado completo se anexa al ledger.
Desactivar/revocar cierra sesión y listener, invalida cookies/tokens y registra evento administrativo.

## 7. Seguridad y recursos

Sin IP confirmada, token válido o ACL, fail closed; TLS cuando corresponda a la superficie.
Token dedicado no es clave de API del modelo; nunca mostrar, loggear ni persistir plano en repo.
Rechazar wildcard, loopback inesperado para modo remoto, interfaces LAN y cambios DNS/peer no autorizados.
Rate limit, expiración, protección CSRF/replay, aprobación explícita y auditoría redactada.

## 8. Persistencia y compatibilidad

Preferencias disabled/ACL se versionan localmente; secrets se guardan en almacén apropiado del host.
No persistir tokens/cookies en sesiones ni export de soporte; rotación invalida credenciales previas.
ACL desconocida, schema inválido o versión no soportada apaga servicio en vez de ampliar alcance.

## 9. Fallos, cancelación y recuperación

Bind ocupado o readback distinto cierra listener y reporta dirección efectiva observada.
Cancelación de approval niega tool y registra actor/outcome sin ejecutar body.
Token comprometido: revocar, cerrar sockets y rotar; verificar nueva ACL antes de reactivar.
Caída del ledger o policy deja nuevas acciones privilegiadas denegadas.

## 10. Aceptación positiva y negativa

Positiva: readback muestra IP Tailscale exacta, listener accesible desde peer autorizado y token/ACL aplicados.
Positiva: peer no autorizado se deniega; tool peligrosa espera aprobación y genera audit record.
Positiva: apagar/revocar cierra listener y credenciales anteriores dejan de servir.
Negativa: tests sin red real comprueban configuración/bind fail-closed, pero no prueban conectividad Tailscale.
Negativa: rechazar wildcard/LAN, token vacío, ACL permisiva, approval omitida o auditoría ausente.

## 11. Verificación y rollback

Verificar bind con socket real, peer Tailscale local disponible, auth/ACL y casos negativos desde otro contexto.
Sin CLI/IP Tailscale local, registrar prueba de red como pendiente; no inventar IP ni simular reachability.
WP-1.5 sigue sin acreditación aquí; G1 depende además de drivers reales y smoke.
Rollback: apagar servicio, cerrar listener y revocar token; preservar ledger y configuración previa redactada.
