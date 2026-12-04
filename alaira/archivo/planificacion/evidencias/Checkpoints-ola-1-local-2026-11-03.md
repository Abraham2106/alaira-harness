# Checkpoints de ola 1 — entrega local/API cerrada

Estado: done_local_delivery. Commit `879513a9b7` en `alaira/main`. Este cierre comprende los cinco checkpoints acordados; no cierra G1 original ni todas las olas del WBS.

- [x] **CP1 — Configuración API usable:** políticas editables en el formulario existente de Plugins y guardadas en el perfil. El host valida la tarifa y conserva la anterior si se intenta guardar un valor inválido. Credenciales fuera de este formulario; sin tarifas reales inventadas.
- [x] **CP2 — Activación local:** audit y policy habilitados en el perfil actual, con copia previa privada. App en `http://127.0.0.1:3080/`, PID 33648; formulario API disponible, acceso anónimo401 y archivo SQLite local creado. Clases explícitas cubren las32 herramientas observadas del preset estándar. Extensiones nuevas requieren clasificación.
- [x] **CP3 — Conexión completa:** perfil dsh web construido → autenticación owner → sesión → herramienta nativa read → registro SQLite. echo_probe sin clasificación se rechaza y también queda auditado. Recorrido: 1785 ms y 28 registros, con modelo simulado; no es benchmark de modelo. Evidencia: `CP1-CP5-web-local-2026-11-03.json`.
- [x] **CP4 — Auditoría de rechazos tempranos:** tools/settled espera observadores independientes incluso cuando se omite pre/post. Se prueban JSON inválido, cancelación previa, fallo temprano y observador que falla. Fallo de auditoría bloquea posteriores operaciones privilegiadas; no puede deshacer efectos ya ejecutados.
- [x] **CP5 — Entrega:** fuentes, configuración, referencias generadas y documentación guardadas en Git con hooks normales aprobados. Corregida además la regresión visual detectada por el usuario: faltaban los registros de Load/Unload y Local models en el entry del cliente. El navegador recargado muestra Load y bloquea editor/Enviar si el modelo no está cargado.

## Evidencia y límites de validación

- Compilación completa build:artifacts 7/7,445.78s. El agregado cliente de build:check pasó; el agregado host detectó un uso incorrecto de Runtime en una nueva prueba, corregido y revalidado mediante `tsc -b tsconfig.host.json` EXIT0. Tras la corrección de UI, tipos y bundles de los paquetes afectados aprobados; no se repitió la compilación global.
- Última tanda focalizada:46/46 API/policy/Loader. UI:23/23 apply y local-chat. Tanda anterior166/166 de API, settings y PTC. No sumar estas tandas como pruebas únicas: hay solapamiento.
- Lint focalizado y hooks de commit aprobados. Un aviso de directiva oxlint-disable preexistente sin uso no bloquea el hook. Catálogo Cordis: 127 artefactos, 3 actualizados; firmas y docs de tools/settled sincronizadas.
- Captura real: `Load-restaurado-2026-11-03.jpg`; explicación: `Load-UI-registro-2026-11-03.md`. El envío aparece deshabilitado con instrucción de Load. La selección NVIDIA RTX2050 se conserva; no se cargó un modelo ni se midió otra inferencia para esta corrección de registro.
- El escáner de estados solo reconoce términos de texto; encontró todos los marcadores. El fetch sin autenticar devuelve401 esperado. La verificación visual procede del navegador autenticado, no de esos escáneres.
- React Doctor no se ejecutó: revisión automática bloqueó posible envío de código privado. No se eludió ni se pidió ampliar permisos; se usaron verificaciones locales.

## Incidencias conservadas y configuración del usuario

Los intentos attempt1–4 del recorrido sintético documentan arranque agotado durante presión de memoria, overlay protegido, modelo de prueba no anunciado y chunk inválido del adaptador simulado. El último intento pasó, cerró su host normalmente y eliminó su home de prueba. No se relajaron protecciones. Al activar la app se corrigió el orden de --patch antes de los argumentos del servidor; el chequeo final del perfil actual confirma Ready=true,ApiFormAvailable=true,AnonymousStatus=401,AuditFileExists=true.

El perfil conserva modelos y sesiones; backup privado en `.runtime/checkpoints-profile-before.yml`. Telemetría y envío de sesiones siguen desactivados. No nuevas cuentas, claves, pesos ni conexiones MCP. RC sigue sin montar. Los errores de turnos anteriores permanecen en el historial. Firefox debe refrescarse con Ctrl+R para recibir el cliente reconstruido.

Pendientes del WBS: RC aplazado, autoridad/confinamiento no local y de evaluación, validaciones live de proveedores no disponibles y olas posteriores. No atribuir esta evidencia sintética a DeepSeek oficial, a aislamiento OS ni a la RTX2050.
