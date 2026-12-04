# Relevo de agentes — Alaira Harness

## B8 — Userland aislado en Docker (prueba fixture), 2026-11-12

status: in_progress; ejecución directa sin subagentes; G1–G4 abiertas; sin commit/push.
implementation: preflight, tools, guards y verifiers por `UserlandIsolatedExecutor` + `DockerEvaluationRunner`; sin fallback host; process/network/admin rechazados; recibos hash-only. Web recibe config Docker por env vars, pero self-improving sigue apagado. Launcher fija root/pins de 12 artefactos y configura solo la imagen local esperada por digest, sin pull. `CampaignEvaluator.toProposerView` y proyecciones host/loop limitadas a held-in; cada traza valida su pertenencia y el payload rechaza métricas/hash/semillas held-out/sealed.
verification: Docker real 1/1, decoys host-only D_ho/D_sl/ledger no visibles, escritura en `/work` denegada y digest de ledger host sin cambios; userland 11/11; host-start Docker 9/9; self-improving 18/18; suite completa Loader 25/25 (484.68 s, sin inferencia/servicios externos); pins 3/3; suite de integridad/particiones/proposer/self-improving 33/33; tsc + bundle EXIT 0; pares 2/2. Launcher encontró imagen; dev Web anunció ready en 3081; Vite terminó con advertencia de chunk grande.
remaining: UI autenticada/funcional pendiente; producción en 3080 chocó con listener preexistente, que se dejó intacto; I1 raíz externa/no-edición; I2 separación proposer/evaluador y ataques sobre datos reales D_ho/D_sl; I3 escritura fuera de Σ, alteración ledger y CLI bypass. Sin inferencia ni campaña científica.
evidence: planificacion/evidencias/B8-preflight-fail-closed-2026-11-12.md

## WP2.7 — Evaluación de archivos en memoria, 2026-11-07

status: in_progress
owner: root, ejecución directa, reanudada a las 05:03 tras espera autorizada
commit: e1977159d6; hooks normales aprobados; sin push
implementation: read_file/write_file sobre fixtures y outputs en memoria, sin filesystem host ni procesos; límites y rutas validados antes del commit auditado; verifier solo inspecciona escrituras reales
verification: el proceso interrumpido terminó 22/22 casos, sin omitidas; no se duplicó. Tipos y lint finales EXIT=0, bundle 60,23 kB e import compilado aprobados; pruebas de archivos usan modelo fixture, no baseline nativa
remaining: captura Git real, baseline agregada/reproducible, integración/UI y demás WPs; G1 original/G2–G4 abiertas
scope: sin GPU nueva ni cambios en homes/pesos/sesiones; RC aplazado, DeepSeek oficial excluido; telemetría/envíos off
evidence: planificacion/evidencias/WP2.7-archivos-2026-11-07.md

## WP2.7 / WP2.3 — Nemotron y herramienta nativos, 2026-11-07

status: in_progress
owner: root, ejecución directa
commit: biblioteca e426aa9d4a; helper e33d48a3c5; hooks normales aprobados; sin push
verification: segundo intento con Nemotron real/RTX2050 pasó modelo → herramienta Docker → modelo → verifier; seis registros de auditoría; Load 42555 ms, evaluación 5000 ms, VRAM 234→3099→234 MiB; contexto nativo 16384/salida 1024; Unload y rango vacío, host exit0
negative: primer intento omitió herramienta y se conserva fail; su respuesta textual correcta no se contó como tool calling
ownership: SQLite tras primer Unload free/epoch1/cero claims; prueba de un owner, sin certificar recuperación/multiproceso
remaining: baseline agregada/reproducible, archivos/Git y UI, demás WP2.3/WP2.7; baseline=false. No reabrir conversación/Load aceptados ni repetir este caso sin cambio justificado.
evidence: planificacion/evidencias/WP2.7-Nemotron-mediador-2026-11-07.md

## WP1.3 / WP2.7 — Mediador de evaluación aislada, 2026-11-07

status: in_progress
owner: root, ejecución directa
commit: e426aa9d4a; hooks normales aprobados; sin push
implementation: ModelTaskEvaluator conecta modelo prestado, herramienta aislada única, autoridad revocable, auditoría y cola CPU durable; no habilita sesiones generales ni herramientas host
verification: 19/19 casos focalizados, un contenedor nativo con modelo fixture; tipos y lint EXIT=0; bundle 56,80 kB y recorrido compilado con seis registros/cleanup confirmado aprobados; nativeModel=false, baseline=false
remaining: modelo real y baseline reproducible, tareas de archivos/Git, agregación/UI y demás WP2.3/WP2.7; G1 original/G2–G4 abiertas; QVAC apartado, RC aplazado, DeepSeek oficial excluido
evidence: planificacion/evidencias/WP2.7-mediador-aislado-2026-11-07.md

## Reconciliación del foco de las olas — 2026-11-07

status: in_progress
owner: root, ejecución directa; sin subagentes
review: HEAD 115128581d; revisión de fuentes y evidencias históricas, sin nuevas pruebas ni compilaciones
completed_local: auditoría operativa entregada el 4 de noviembre; runner CPU aislado y runs durables demostrados el día 5. No rehacer esos componentes.
remaining_security: conectar admisión efímera de evaluación y herramientas mediadas al executor aislado, con decisiones/resultados auditados y revocación/cancelación; hoy las sesiones generales siguen denegadas.
correction: specs 07/08 ya no dicen que toda auditoría/seguridad sea solo propuesta; el cierre remoto pendiente no invalida la entrega local.
qvac: WP2.2 aparcado; generación/cancelación/Unload nativos positivos pero cierre del perfil fallido; no PASS completo.
gates: G1 original y G2–G4 abiertas; RC aplazado, DeepSeek oficial excluido. No porcentajes nuevos ni cierre de puerta.
evidence: planificacion/evidencias/Reconciliacion-olas-2026-11-07.md

## WP2.1 / WP2.3 — Control Unload en error, 2026-11-07

status: in_progress
owner: root, ejecución directa
implementation: acción de limpieza visible en error soportado en chat y panel; usa controlador existente y mantiene canSend bloqueado
verification: 10 casos y 2 focalizados solapados aprobados; tipos, lint, pares y hooks normales aprobados; browser 355,43 kB y Node 1,05 kB compilados; visual pendiente
commit: 115128581d; sin push
remaining: revisión visual real del error, demás partes de WP2.1/WP2.3 y G2; sin restart del usuario

## WP2.3 — Reserva persistente llama.cpp, 2026-11-07

status: in_progress
owner: root, ejecución directa
implementation: SQLite/CAS antes de spawn GPU, epoch por admisión, claims por slot, cuarentena y liberación solo tras rango nativo vacío; sin expiry/takeover
verification: 23 casos focalizados, tipos del paquete, lint staged, guía/pares y hooks normales aprobados; bundle final 294,82 kB; perfil web cold temporal aprobado
commit: b4aecd2d86; sin push
remaining: Unload disponible en UI de error, otros motores, cola durable/prioridad entre procesos, reconciliación de crashes y evidencia GPU; WP2.3/G2 abiertas

## WP2.3 — Rango nativo obligatorio, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: requireOwnedRange en spawn; llama.cpp lo exige; fallback/SSH rechazan antes de crear objetivo
verification: 2 casos locales y 1 SSH aprobados; tipos de 4 paquetes, type-equiv, pares, guía, bundles, composición web y hooks normales aprobados; 2 casos de extracción recuperados tras presión de memoria
commit: f462bfd25c; sin push
remaining: reserva GPU durable/CAS/fencing/recuperación y otros motores; no cierra WP2.3/G2

## WP2.3 — Proceso llama.cpp administrado, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: lifecycle usa subprocess montado; Unload espera el mismo rango, retiene propiedad si no confirma vacío; credenciales ambientales excluidas por tombstones
verification: 21 casos focalizados, tipos host, lint staged, hooks normales y bundle 287,61 kB aprobados; composición web temporal aprobada
commit: 6ffb1504a5; sin push
remaining: acreditar rango nativo y reserva GPU durable/CAS/fencing/recuperación; WP2.3/G2 abiertas

## WP2.3 — Parada confirmada llama.cpp, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: conserva identidad del modelo ante timeout/error de stop; limpia listener y permite reintento
verification: 11 casos focalizados, tipos host, lint staged y hooks normales aprobados; bundle 287,95 kB generado; lint completo conserva incidencias fuera del cambio
commit: effeafac69; sin push
remaining: rango nativo y ownership GPU durable; WP2.3/G2 abiertas

## WP2.3 — Prioridad de cola local, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: prioridad user/background con aging, promoción de preparación pendiente y no preemption; integración en chats/registry/llama.cpp
commit: 32e2093e94; hooks normales aprobados; sin push
verification: grupos focalizados 25 y 24 aprobados (solapados), tipos host y bundle 287,80 kB; perfil web temporal y hooks aprobados; worktree limpio
remaining: ownership GPU durable, fencing/rango/descarga y recuperación; WP2.3/G2 abiertos; WP3.1 espera G2
evidence: [WP2.3-prioridad-cola-local-2026-11-06.md](planificacion/evidencias/WP2.3-prioridad-cola-local-2026-11-06.md)


## WP2.6 — authenticate ACP opt-in, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: método opcional validado antes de spawn, anunciado por el servidor y enviado antes de session/new; sin selección automática ni login de producto
commit: d80aa9cd14; hooks normales aprobados; sin push
verification: 5 casos con fixtures de proceso, tipos host, lint, catálogo/pares y hooks aprobados; bundle final 20,52 kB aprobado; worktree limpio
remaining: conformance/versiones de productos, admisión y confinamiento OS; ninguna CLI o cuenta nueva habilitada; G2 abierta
evidence: [WP2.6-authenticate-optin-2026-11-06.md](planificacion/evidencias/WP2.6-authenticate-optin-2026-11-06.md)


## WP2.5/2.6 — Versiones y negociación ACP, 2026-11-06

status: in_progress
owner: root, ejecución directa
commit: 2dd5e12c33; hooks normales aprobados; sin push
implementation: rechazo de protocolo ACP incompatible antes de session/new; guía de actualización; matriz distingue paquete/ejecutable/protocolo
verification: 3 casos con procesos de fixture, tipos host, lint, pares y guía aprobados; Codex --version reportó 0.153.4, sin certificar tareas/cuentas/OS; bundle final 19,19 kB aprobado; worktree limpio
remaining: authenticate para backends que lo exigen, admisión/confinamiento y conformance nativa por producto; WP2.5/WP2.6/G2 abiertos
evidence: [WP2.6-versiones-y-negociacion-2026-11-06.md](planificacion/evidencias/WP2.6-versiones-y-negociacion-2026-11-06.md)


## WP2.5 — Wrapper de agente, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: RoutedAgentDriver usa startActivation, admisión host obligatoria y propiedad hasta limpieza confirmada; sin registro CLI automático
commit: 2e125d4d2f; hooks normales aprobados; sin push
verification: 7 casos sintéticos, tipos host/paquete, lint y pares aprobados; bundle final 11,23 kB aprobado; worktree limpio
remaining: admisión nativa cualificada, versiones/protocolos por proveedor y confinamiento real; WP2.5/WP2.6/G2 abiertos
evidence: [WP2.5-wrapper-agente-2026-11-06.md](planificacion/evidencias/WP2.5-wrapper-agente-2026-11-06.md)


## WP2.5 — Consumidor Codex, 2026-11-06

status: in_progress
owner: root, ejecución directa
commit: c705f76cc3; hooks normales aprobados; sin push
implementation: maxProtocolFrameBytes opcional validado antes de spawn; fallos estrictos conectados al fatal/lifecycle existente; sin cambios de permiso nativo
verification: 4 casos seleccionados aprobados, 55 fuera de selección; tipos host, catálogos y bundles finales aprobados (Codex 32,21 kB); worktree limpio
remaining: wrapper común AgentDriver, versión/capacidades y confinamiento OS real; no certifica WP2.5/WP2.6/G2
evidence: [WP2.5-codex-consumidor-2026-11-06.md](planificacion/evidencias/WP2.5-codex-consumidor-2026-11-06.md)


## WP2.5 — Framing compartido, 2026-11-06

status: in_progress
owner: root, ejecución directa
implementation: modo opcional estricto/acotado en sdk-protocol existente, dialectos estándar/Codex, errores sin payload y cierre terminal
commit: ac48a92292; hooks normales aprobados; sin push
verification: 34 comprobaciones seleccionadas, tipos host/paquete, lint, bundle 12,78 kB y smoke del artefacto compilado aprobados; sin CLI real
remaining: wrapper AgentDriver, versión/capacidades, eventos/terminales y confinamiento; WP2.5/WP2.6/G2 abiertos
evidence: [WP2.5-framing-compartido-2026-11-06.md](planificacion/evidencias/WP2.5-framing-compartido-2026-11-06.md)


## WP2.4 — Contexto acotado, 2026-11-05

status: in_progress
owner: root, ejecución directa
implementation: paquete opt-in context-policy; overlays cerrados con versión/hash, límites inmutables de deployment y metadatos del backend; salida en agent/request y admisión de entrada en llm/stream; sin editar core/agent-loop
commit: a4a58d7580; hooks normales aprobados; sin push
verification: 11 comprobaciones focalizadas, tipos host finales, lint, bundles y perfil web real con guardado/rechazo atómico/header/reinicio aprobados
evidence: [WP2.4-contexto-acotado-2026-11-05.md](planificacion/evidencias/WP2.4-contexto-acotado-2026-11-05.md)
remaining: compaction/spill editables bajo cuotas/redacción reales, inyección rastreable y perfiles userland protegidos; esta entrega parcial no cierra WP2.4 ni G2

## WP2.2 — Contrato común local, 2026-11-05

status: needs_review
owner: root, ejecución directa
commit: 91e6bec1b5; hooks normales aprobados; sin push
implementation: cuatro motores publicados; bridge compartido por API/locales; cierre y validación de rol/versión; permisos y pipeline LLM existentes conservados
verification: 30 comprobaciones de contrato, 4 API seleccionadas, tipos host/bundles y perfil web real frío aprobados; no inferencia nativa nueva
remaining: validación live de Ollama/QVAC/LM Studio y UI de roles; G2 abierta
evidence: [WP2.2-registro-comun-2026-11-05.md](planificacion/evidencias/WP2.2-registro-comun-2026-11-05.md)


## Checkpoint 2026-11-05 — Docker y comienzo de ola 2

Commit f97b72de02 (alaira/main). Backend aislado CPU implementado y observado en Docker Linux desde Windows. 60/60 comprobaciones, tipos host y bundle aprobados; recorrido real tarea → contenedor → verifier → SQLite/reapertura. WP2.3 parcial CPU y WP2.7 fase B iniciada. Sin cola/ownership GPU, baseline de modelo ni adaptadores CLI todavía. No habilitar sesiones/tools de evaluación generales por este resultado; RC continúa apagado y DeepSeek excluido. Ver [evidencia](planificacion/evidencias/Ola1-Docker-Ola2-runs-2026-11-05.md).


## Checkpoint de cierre local — 2026-11-04

Commit 775ea3ee73 (alaira/main). Auditoría operativa ampliada y seguridad restrictiva de evaluación comprobada: 50/50 casos focalizados, tipos host/lint/bundles y composición web real aprobados; app actualizada activa en 3080. Aislamiento OS de candidatos todavía no disponible; no declarar G1 cerrada. Ver [evidencia](planificacion/evidencias/Cierre-local-seguridad-auditoria-2026-11-04.md).


## Alcance vigente — 4 de noviembre de 2026

El usuario aceptó manualmente el funcionamiento del modelo local tras conversar y descargar/cargar el modelo. Esta aceptación no añade mediciones nuevas de VRAM ni benchmarks. La validación del proveedor DeepSeek oficial queda excluida por instrucción expresa; se conserva su código y la atribución MIT. RC permanece aplazado y desactivado. Para la entrega de ola 1 sin RC, los únicos pendientes son seguridad de evaluaciones y operación de auditoría; no reabrir los recorridos locales ya aceptados. Esto no cierra las olas 2–4 ni la G1 original.


## Checkpoints locales cerrados — 2026-11-03

Commit `879513a9b7`: configuración API live en el formulario existente, audit/policy opt-in declarados y habilitados en el perfil del usuario, cobertura de finalizaciones tempranas mediante tools/settled y reparación del registro cliente de Load/Unload y Local models. App actual en127.0.0.1:3080,PID 33648; telemetría/envíos apagados, RC sin montar.46 pruebas API/policy/Loader y23 de UI pasaron; build:artifacts 7/7, tipos host/cliente según evidencia, hooks normales aprobados. El scope cliente libera su controlador por binding; no eliminar esos registros al sincronizar upstream. Ver `planificacion/evidencias/Checkpoints-ola-1-local-2026-11-03.md` y captura `Load-restaurado-2026-11-03.jpg`. G1 original y olas posteriores siguen abiertas; este cierre es la entrega local de CP1–CP5.


## Integración WP2.7 fase A — 2026-11-03

Root corrigió e integró la entrega L11 en `alaira/main`, merge `21fdd44cbd`, conservando los commits externos y su worktree. Cuatro fallos de revisión resueltos; 48/48 pruebas, tipos del paquete/host, lint, bundle y hooks aprobados. Véase `planificacion/evidencias/WP2.7-review-master-2026-11-03.md`. No repetir esta integración ni editar la lane externa. WP2.7 fase B/G2/WP2.4 siguen pendientes; RC aplazado. ToolPolicy local quedó preservado antes del merge en `93b1239d20`.


## Objetivo vigente WBS0–4 — ejecución directa, G0 cerrada

INSTRUCCIÓN VIGENTE POSTERIOR: el usuario aplaza RC. No seguir desarrollando RC/sandbox remoto/UI remota ahora; mantenerlo opt-in y apagado. Priorizar base local, APIs y policy/audit local. HEADa9eacced22 confirmado limpio, hooks normales del incremento anterior aprobados. Credenciales OpenRouter/OpenCode aportadas solo para pruebas mínimas, fuera de repo/logs/docs; no confundir validaciones de proveedores. G1original queda abierta por RC aplazado y cualquier criterio cloud faltante; el objetivo completo sigue activo, sin subagentes.

HEAD nuevo: dc98928b17, árbol limpio/hooksnormales. Smoke cloud real y perfilweb guardados sin secretos; Gateway/SessionController+OpenRouter+tool/auditpasados,5639ms, no clicsUI. Ver Checkpoint-W1-local-priority-2026-11-03.md. Todos los handles propios terminales. Siguiente: configuraciónusable en perfilnormal/UI y policy/auditlocal; no repetir llamadascloud pasadas, no RC. El otro agente externo propuesto para WP2.7faseA se coordina por su lane/reporte propio sin tocar sus archivos; no se lanzó desde este chat.

Incremento posterior pendiente de commit: audit de denegaciones anteriores al body mediante tools/post-execute esperado, sin editarcore ni RC;WeakSet evita outcomes duplicados.27casos Policy/Loader pasados, tipospaquete/lint/bundle/par pasados. Residualearlyfinal que salta post-execute permanece explícito. Ver Checkpoint-W1-local-denials-2026-11-03.md. Settingsactual no ofrece formulariogenérico para policiesAPI no-volatile; no incorporar el probe descartado de roottransform+volatile (Cordis lo rechaza). Continuar configuraciónusable/inventario policy-auditlocal, no RC ni nuevas llamadascloud ya aprobadas.

HEAD posterior confirmado: e156566928, árbol limpio/hooksnormales, incremento de denegaciones integrado. Tiposfocalizados de fixtures también pasados. No handlespropios pendientes. Seguir la siguiente acción de arriba sin repetir commit/pruebascloud/GPU ni trabajarRC. G1original permanece abierta.

Actualización cloud real: scripts/alaira-api-live-smoke.mjs ejecutó texto/conformidad, llamada de herramienta y cancelación activa cliente con OpenRouter gratuito. Modoagent usó AgentLoop/ToolPolicy/SQLite reales, dosrequests/unaecho_probe/idle4587ms y audit decisión+outcome. Evidencias W1-openrouter-*-2026-11-03.json. Clave stdin solo memoria, no en argumentos/archivos; temp eliminado. NO interacción con UI3080 ni Gatewayproducto; invocation de entrada es de prueba y Peerowner real. Usuario informado. Siguiente: integración usable de configuraciónAPI y recorrido UI/Gateway/SessionController, policy/audit local; no continuarRC ni repetir estas llamadas ya pasadas. DeepSeekoficial/OpenCode pendientes propios. No handles de smoke vivos.

Actualización posterior web: dshweb perfilreal+Gateway/SessionController HTTP ya pasados,5639ms,echo_probe/auditSQLite y respuesta final;W1-openrouter-web-2026-11-03.json. Cierreexit0, homefinaleliminado. Causa real anterior: bundle SessionController obsoleto, regenerado de source correcto con Typert/host exit0; no debilitarpolicy. Scripthelper web restringe tools por agent.ctx, no global. Intentosfallidos sanitizados preservados; primercleanupEBUSY dejóSQLite sintético fuera del repo, no eliminación acreditada ni hostvivo hallado por ruta. No interacciónvisual/clics ni claves/configuracióncloud persistidas en3080. Siguiente: guardar scripts/doc y cerrar configuraciónusable/permiso/auditlocal, sin RC. Todos los handles de esta prueba/bundle terminales.

Checkpoint más reciente, sobre 7d7628176a: SessionAdmission/SessionAuthority integrado entre RC y ToolPolicy, sin nuevos workers ni cambios L4/L5. Solo el Peer del carrier obtiene permiso de prompt; actor/origen durable no restaura permiso ejecutable al reiniciar ni permite transferir chats de otro actor. Matriz lógica no-local y approvals/revalidación implementadas; RC aún niega todas las tools sin confinamiento nativo. Revocación cancela señales y solicita Agent.cancel; el hook agent/request bloquea nuevas generaciones sin permiso.

Policy25/25 final, carrier10/10, Loader1/1 pasados (36 casos distintos, límites en Checkpoint-W1-authority-2026-11-03.md). AgentLoop real/proveedor LLM sintético: abort, cierre e idle comprobados, sin GPU/tailnet. Tipos de paquetes y fixtures, lint, bundles/importación Node, catálogo127/3 y luego127/0, tres pares consistentes. Commit nuevo pendiente; no procesos propios en curso al cerrar esta revisión.

RESUME_FROM nuevo: guardar incremento con hooks y continuar barrera explícita de quiescencia Agent.whenIdle en cierre RC, confinamiento nativo por tool y proveedor evaluación, Gateway/SessionController real, descendientes/audit/UI/streams y tailnet. No declarar que cancelar equivale a haber esperado todos los Agents de fondo; no elevar remoto a owner ni habilitar tools por su etiqueta. G1–G4 siguen abiertas; ejecutar directamente, sin subagentes y sin cuentas/pesos nuevos.

HEAD prioritario: `7d7628176a`, árbol limpio, hooks normales aprobados. Carrier RC opcional guardado; oncecasos distintos comprobados (última suite HTTP7/7). Todos los handles propios terminales. Seguir los pendientes de autoridad remota/ToolPolicy/confinamiento/Gatewayproducto/streams/tailnet de abajo; no volver a ejecutar el commit ni los checks ya aprobados sin causa. WP1.5/G1–G4 siguen abiertos.

Checkpoint prioritario nuevo (baseb61ffe70dd): carrier RC opcional implementado directamente en packages/alaira/remote-control, sin tocar laneL5. No está montado en perfilweb. Listener disabled por defecto; IP/StableID confirmados por CLI local desde socket, token propio/TTL/rotación/revoke, grants exactos sin owner/global y admisión auditada antes del bridge Connection reutilizado. ToolPolicy es dependencia obligatoria y aún rechaza prompts no-owner. Sin cuenta, instalación Tailscale, GPU, pesos o telemetría.

Actualización final: credencial re-resuelta por request; cambio externo invalida el uso del valor anterior. Siete regresionesHTTP finales pasadas, oncecasos distintos con los cuatroCLI; tipos paquete/lint/bundle/pares finales pasados. El agregadohost exit0 previo precede este último ajuste y no se presenta como gateglobal de esta versión. Todos los handles de ese checkpoint terminales.

Diezcasos iniciales y seisregresiones HTTP posteriores al cierre agregado pasaron; son CLI/credenciales sintéticos y HTTP/Peer/ACL/SQLite/Loader reales, no Gatewayproducto/tailnet. Tipos del paquete y agregado host (handle49309 terminal exit0), lint/bundles/Nodeimport/defaultsdisabled/proveedorlocal real y catálogo/pares pasados. El caso adicional de credenciales y commit final7d7628176a constan arriba. Ver Checkpoint-W1-remote-carrier-2026-11-03.md y WP1.5 en TASK-PLAN.

RESUME_FROM prioritario: desde HEAD7d7628176a, continuar admisión remota por sesión y revocación al ejecutar tools, matriz/approvals/confinamiento/descendientes/audit completo, Gatewayproducto/UI/WS y tailnet existente. Tailscale no está instalado según PATH/rutausual. No elevar a owner, no asumir IPconfig como interfaz comprobada y no cerrarG1 por fixtures. Todas las olas0–4 siguen en alcance; ejecución directa prevalece sobre el objetivo manager/Luna antiguo. No procesos/checks propios ni lockGPU pendientes.

Checkpoint prioritario más reciente: HEADb61ffe70dd, árbol limpio, hooks normales aprobados. ToolPolicyopt-in conecta admisiónhost antesInbox a auditoría y tools.guard final. Diezcasos de política+unLoader+ochoSessionController pasaron; tipos/lint/bundle/artefactoconstruido/catálogo/pares pasados. Un fallo técnicoBadRequest del auto-review Git se resolvió reintentando con la misma revisión obligatoria; stage/commit completados sin bypass.

Límites actuales obligatorios: no se monta ToolPolicy en perfilweb todavía; non-owner/evaluación bloqueados, no implementados. Ownerprincipal clasifica autoridad de host, no ubicación de red. Falta matrizremote/eval, Tailscale/socketidentity, sandboxOS, admisiónsubagentes, cobertura completa de denegaciones y despliegue. WP1.3/1.4/G1siguen abiertas. Sin bindings no fallbacklocal. No agregar SessionEvent obligatorio desconocido ni fusionar lanesL4/L5 a ciegas. Ver Checkpoint-W1-policy-admission-2026-11-03.md y TASK-PLAN.

RESUME_FROM actual: cerrar esas brechas sobre el plugin integrado y revisar laneL5/RemoteControl spec10. Mantener acceso local explícitamente autorizado, telemetría/envíos apagados y RTX2050. No hay builds/smokes/commits propios ni lockGPU pendientes. No repetir pruebas/GPU pasadas sin cambio o preocupación concreta; build:artifacts/build:check se deben ejecutar al cerrarG1 con alcanceintegrado. Ejecución directa sin nuevos subagentes continúa.

Checkpoint prioritario actual: HEAD84b5ff59ef, árbol limpio, hooks normales. API integrada b364a5b9c4 +fixdefaults57c1c62ce0; diezcasos reales Loader/adapters con SSE sintético local y composición construida pasaron. Tope estimado por request, sin reservas/períodos; cloud/live pendiente, no declararWP1.2/G1cerradas. Ver Checkpoint-W1-API-2026-11-03.md.

Auditoría storage integrada84b5ff59ef: SQLite real WAL/FULL/immediate, hechos estrictos/IDsopacos, append+hashchain+triggers, sietepruebas/Loader/reopen y artefacto construido pasados; tipos/lint/bundle/pares/catálogo pasados. WP1.4 sigue parcial: falta wiring de decisiones/aprobaciones/outcomes a policy/admisión/RC. No hay ancla externa contra reemplazo/truncado completoDB ni ACLWindows nuevas. Ver Checkpoint-W1-audit-storage-2026-11-03.md.

RESUME_FROM actual: implementar origen confiable y tools.guard monotónico usando hooks reales, leyendo specs07/08/09 completas y preserve lanesL4/L5. En core/tools ToolGuard corre tras pre-execute/aprobaciones y solo puede denegar. PeerScope.principal se fija por códigoHost al crear peer; ctx.invocation es in-process y nunca parámetro wire. No confiar en origin declarado por cliente, no fallbackausente→local ni SessionEvent nuevo obligatorio desconocido. Investigar admisión en API session-controller/commands y RemoteInvocation antes de conectar. Métodos API prompt ya usan principalOf(ctx.invocation) para source durable, pero eso por sí solo no fija límites técnicos de tools. No hay procesos propios pendientes ni lockGPU. Objetivo activo; usuario pidió ejecutar sin subagentes y sin preguntas rutinarias.

Checkpoint posterior prioritario: HEAD0d6e1b1193, árbol limpio y hooks normales aprobados. WP1.1 terminada: ChatResidency usa solo ChatEngines, sin ramas ni imports por motor. Registry confirma release antes de reemplazo, identifica estados por provider+modelo y conserva ownerModelDriver/dispose existente.19casos registro/chats y17transporte/conformidad pasaron, tipos/lint/bundle también. Smoke actualizado W1-registry-native-2026-11-03.json: contexto32768 nativo bajo memoria disponible, RTX2050, Load41,025s, respuesta19,977s/3tokens, VRAM453→3289→453MiB, Unload/cierre limpio y lock liberado. Las cifras de65536 del checkpoint anterior siguen válidas para esa ejecución diferente; no convertirlas en un valor siempre disponible.

RESUME_FROM actual: WP1.2/spec06, bridges OpenRouter/DeepSeek con límites y coste fail-closed, usando adapters existentes y fixtures declaradas sintéticas. No cuentas nuevas ni requests facturables; la evidencia live requiere acceso/coste autorizado, no inventarla. Después completar1.3–1.5 revisando lanesL4/L5 preservados. G1–G4 siguen abiertas. No hay builds/smokes/commits propios pendientes. Ver Checkpoint-W1-registro-2026-11-03.md y TASK-PLAN.

Último checkpoint: HEAD175398ed45, árbol limpio y hooks normales aprobados. Cola/puertos integrados2e7ac93046; bridgeModelDriver y readback nativo integrados175398ed45. La evidencia nueva W1-native-context-readback-2026-11-03.json sí confirma65536 desde /props, Load38,735s, respuesta20,633s (3tokens; no TPS sostenido), VRAM351→3169→351MiB enRTX2050, Unload y cierre limpio. La guardia final de respuesta superada se compiló después, sin repetir GPU por esa sola rama. Errata para contexto histórico en Correccion-contexto-readback-2026-11-03.md. No atribuir32768/65536 previos a readback.

Reanudar completando lifecycle/registry común y coordinación de chat según spec05; luego1.2–1.5. G1–G4 abiertas. Tipos/bundle locales y lint pasaron;31pruebas parser/fábrica/chats y15de transporte/conformidad pasaron. Gates globales de configuración/enlaces tienen deuda previaD13/D15, no errores de esta guía/composición web. No quedan procesos de build/smoke/commit ni lockGPU propios pendientes. No repetir estas comprobaciones sin causa nueva.

Esta entrada prevalece sobre bloqueos y planes históricos inferiores, que pertenecen a objetivos anteriores. El usuario retiró la delegación: este agente implementa directamente, sin nuevos workers ni Cursor. G0 quedó integrada en168ba8b1a9 y tag localG0: contratos reutilizando LLM/subagent, fixtures solo de test,15casos, build:artifacts7/7 y build:check2/2, hooks normales aprobados. Evidencia: `planificacion/evidencias/Checkpoint-G0-contratos-2026-11-03.md` y smoke nativo `G0-native-2026-11-03.json`. No tocar ni integrar a ciegas lanesL0/L4/L5 preservados.

WP1.1 en curso en el árbol principal: nueva cola LocalEngineScheduler compartida, sin cola propia en LlamaCppAdapter; los controles productivos usan scheduler y ChatResidency depende de puertos, sin imports concretos. Tipos locales y31pruebas pasaron antes del último caso de estado desconocido. Pendientes: completar contrato/registry de motores y conformidad nativa, luego APIs/policy/auditoría/RC. G1–G4 no acreditadas. Mantener RTX2050, envíos apagados y pesos/homes/sesiones intactos. TASK-PLAN es el estado canónico.

## Objetivo bloqueado — tercera auditoría consecutiva

update_goal confirmó status blocked. Revalidado: LM1234 sin listener/procesos; QVAC0.22 con esquema model-info SHA256 idéntico al registrado en evidencia. No hay trabajo independiente pendiente que acredite los perfiles estrictos o LM positivo sin estas dependencias. Compilación/tipos aprobados CP22; preservar código, pesos y datos. No repetir builds ni descargas. Reanudar con un servidor LM existente y datos nativos verificables; el objetivo no está completo ni se redujo su alcance.


## Dependencias externas — auditoría consecutiva 2

Revalidado sin cambios: LM1234 sin listener/procesos, SDK2.1.0 y QVAC0.22.0. Contrato QVAC model-info conserva falta de lectura aplicada; hash en evidencia. Sin paso independiente que cierre perfiles estrictos/LM positivo con este entorno; no cambiar código ni repetir builds para aparentar progreso. Objetivo aún activo, umbral de bloqueo tres turnos. Ver Dependencias-perfiles-2026-11-03.md.


## Dependencias externas — auditoría consecutiva 1

Después del progreso CP22 se comprobó: no listener LM1234, no procesos LM/lms ni instalación en rutas habituales; SDK opcional2.1.0. ModelInfoBase.path es relativo, no hash de pesos. QVAC0.22 LoadedModelInfo no da contexto/dispositivo aplicado ni versión runtime; fitProbe sigue siendo estimación. No implementar perfiles estrictos sobre esos supuestos. Evidencia Dependencias-perfiles-2026-11-03.md detalla condiciones para continuar. Código/globalbuild ya aprobados, no compilación pendiente. Objetivo activo, no completo ni bloqueado todavía (primer turno consecutivo de auditoría externa). No repetir downloadMedia/waitForEvent por su espera excesiva; HTTP export ya validado.


## Checkpoint 22 — UI conectada y build integrado aprobado

Resultado final del reload: AX y captura confirmaron recuperación del chat, botón Load y editor/envío deshabilitados; pestaña3/browser2 conservada. No hay una descarga de navegador aprobada ni un bloqueo vigente de Work browser.

Export GET owner-authenticated implementado; UI usa enlace HTTP. Response200/attachment/no-store1204bytes idénticos al perfil, sin campos privados; anónimo401/unknown400. Etiqueta Model load time/SDK load & confirmation evita dato nativo supuesto. Tipos/bundles host/UI aprobados. Global67260 terminó exit0: artifacts7/7 en328.65s,327artefactos; check2/2 en116.33s. No repetir build sin cambio nuevo. UI conectada realmente observada: RTX2050, Load con envío deshabilitado, autoload off, un residente, configuración/perfiles/métricas. Descarga browser NO validada: waitForEvent y downloadMedia se atascaron; no repetir, conservar límite HTTP vs guardado real. Instancia aislada reiniciada con cambios: exec69468, PID7472/puerto3082 confirmado. Tras build live UI quedó vacía por Connection/HMR; reload efectuado, revisar resultado actual antes de más acciones. Token solo en archivo privado, no copiar a evidencia. Restan perfiles QVAC/LM y LM positivo; ver checkpoint22.


## Checkpoint 21 — métricas LM y revisión disponible

LMStudio.state ahora devuelve Load SDK medido solo tras confirmar la misma instancia propia; guard tras getModelInfo evita publicar observación superada. /chat/metrics integra el dato y declara scope SDK+confirmación. Tipos/bundle host y ejecución fría real exit0; sin backend LM positivo. README corrige descripción QVAC y documenta privacidad/métricas. Build global CP20 precede a este cambio; falta integración final posterior. Work browser vuelve disponible. 3080 muestra Failed to fetch, no Host. Instancia aislada3082 viva: exec85348, PID5572 confirmado, pestaña3/browser2 en autenticación local normal, conservada para relevo. Señal de acceso privada foundation-home/foundation-login.txt; no publicar token ni quitar auth. Continuar misma instancia, no duplicar. Ver evidencia checkpoint21; objetivo sigue activo.


## Checkpoint 20 — build terminado y privacidad Git

Handle55685 ya no existe; logs finales foundation-delivery acreditan artifacts7/7 en305.06s,327artefactos, y check2/2 en203.20s. Incluyen métricas nativas/captureSupported. No volver a lanzar ese build por un handle ausente. Gitignore ahora excluye registros privados y temporales; check-ignore aprobado y ninguno de esos registros aparece versionado. Recetas públicas siguen incluidas. Cambios posteriores solo documentación/Gitignore. Ver checkpoint20. Pendiente real: perfiles QVAC/LM, LM positivo con backend existente y revisión visual bloqueada por Work. QVAC LoadedModelInfo no expone contexto/dispositivo aplicados; fitProbe es estimación, no sustituirlo por readback. Objetivo sigue in_progress.


## Checkpoint 19

Build88418 terminó artifacts7/7 y check2/2 exit0, ANTES de incremento nativo/captureSupported. Nuevo callback llama.cpp observa timings nativos sin tocar request ni asumirlos para LM; UI separa decode/prompt/efectiva. Native-timing JSON demuestra Nemotron65536/Q8/RTX2050:3tokens/202.253ms=14.83tps, prefill92.338s, efectiva0.03223tps; no benchmark ni cifras de16k. Unload devuelve710MiB. CaptureSupported API/UI deshabilita guardar QVAC/LM sin ocultar perfiles restaurables y evita identidad de recurso cruzada. Tipos host/UI aprobados. NUEVO build completo55685 activo (artifacts luego check), logs foundation-delivery-*.log: recuperar mismo handle, no duplicar. Instancia aislada cerrada. Pendientes generales en auditoría; no marcar objetivo completo con límites externos sin resolver.


## Checkpoint 18 — guards y persistencia acreditados

Restore Ollama desde servidor detenido pasó. Cambiar temperatura0.3→0.8 rechazó petición en132ms sin output; reset+Unload conservaron binding. Tras reinicio real mismo perfil activo, chat unloaded y servidor detenido. Evidencias phase1/phase2; primer fallo CUDA preservado. Load reintenta máximo1 ante shared-object initialization failed solo con ausencia nativa, nuncaOOMniotroGPU; rama de retry no instrumentada directamente. Tipos/bundle pasaron. CUA revalidado: browser disabled en Work; no usar Firefox nativo para eludir. Build global integrado activo handle88418 (artifacts luego check), logs foundation-final-*.log; recuperar no duplicar. Auditoría explícita de los requisitos en evidencias/Auditoria-base-local-2026-11-02.md: objetivo no completo; perfiles QVAC/LM y LM positivo/revisión visual siguen pendientes. Instancia aislada cerrada, motores descargados.


## Checkpoint 17 — QVAC Load/Unload observado

Probe explícito45.829s pasó; TinyStories1.2MB cargó5.828s y native getLoadedModelInfo confirmó ready; Unload confirmó ausencia. Política QVACCPU conservada, no atribuir a GPU ni herramientas/instruct. requested/submitted512, appliednull correcto. Fuente/bundle nuevos filtran QVAC candidates cuando definición excluye motor y retiran fit llama.cpp del panel; mensajesstop/start ya no dicen que QVAC descarga tras cada petición. Tipos y bundle host pasaron. Observación precede a filtros/mensajes, no reejecutada. Qvac-probe JSON sanitizado sin rutas personales. Ver checkpoint17. Instancia aislada y worker propios cerrados al finalizar.


## Checkpoint 16 — Ornith validado con llama.cpp

Descarga y SHA oficiales completados; observer70528 exit0. Ornith1.5-9B Q4_K_M registrado c98a3545-e81b-4461-8c93-3e8dd54b9280. Factory qwen35, contexto16384/Q8/RTX2050; tarea real tool read+resultado+marcador correcta. Perfil1935bytes guardado/exportado/reimportado sin rutas/credenciales; no restaurado en esta prueba. Carga35.659s; VRAM675→3439→675MiB con Unload. Metrics última petición son tras herramienta, no TTFT de turno ni benchmark comparable. Otros motores para Ornith aún no probados. Ver checkpoint16 + Ornith-inferencia JSON; descarga final en Ornith-download JSON. Instancia aislada se cerró tras descargar modelo; no queda tarea de descarga activa. Continuar pendientes generales, no repetir este recorrido.


## Checkpoint 15 — Ornith descargándose

Receta oficial Q4_K_M Ornith1.5-9B con commit/SHA validado vía API,5.78GB, MIT declarada. Metadata no certifica compatibilidad; factory/plantilla/hardware existentes. Usuarios prevalecen sobre receta por identidad/digest. Tipos y bundle host pasaron; /definitions acredita montaje. Descarga única en instancia aislada3082 (exec5619), observador70528, download1670d575-4a96-489e-be6b-c3c5fa28269d; último estado~25%downloading, progreso JSON Ornith-download-2026-11-02.json. Recuperar mismo handle y proceso antes de actuar, no duplicar ni cerrar servidor mientras descarga. Falta SHA al completar, carga híbrida RTX2050, respuesta/tools/perfil. No decir que9B cabe en4GB. Ver checkpoint15.


## Checkpoint 14 — perfiles Ollama funcionales

ExecutionProfile v1 acepta engine Ollama + formato ollama-manifest, shards vacío y contexto nativo aparte; parser conserva exigencias de llama.cpp. Save usa dispatch wire y snapshot nativo previo verificados contra residente actual. Restore exige manifiesto/version/GPU y contexto nativo, controla revisiones y bind; siguientes peticiones comparan payload/tools antes del envío. API/UI reutilizadas. Tsc host/UI y bundles aprobados. Observación real: perfil1641bytes sin rutas/credenciales, import idempotente, restore y segunda respuesta stop con1024/0.3/0.85 y32tools; VRAM RTX2050 675→2969→675MiB tras Unload. Evento dispatch del checkpoint13 acreditado. Primer fallo CUDA conservado, un reintento pasó. Negativas de guards/binding activo tras reinicio y servidor detenido aún pendientes de observar. Ver checkpoint14 y JSON. Instancia aislada cerrada; continuar QVAC/Ornith/LM positivo e integración final, no reescribir esto.


## Checkpoint 13

PI observa payload ya preparado mediante onRequestDispatch y emite llm/request-dispatch (tipo LLM). LocalMetrics agrega dispatch solo a petición running coincidente, sin auxiliares. Parametros presentes + nombres/hash de herramientas wire; sin prompts/respuestas/headers/rutas. Tipos LLM/PI/host y bundles aprobados. Aún falta observar evento real y usarlo para perfil nativo Ollama: no guardar un preset solicitado como perfil reproducible validado. Hash wire difiere del schemaManifest original usado por llama.cpp. Ver checkpoint13; objetivo activo.


## Checkpoint 12

Editor Ollama generación integrado en LocalConfigurationPanel existente. DTO normalizado con requested.modelId/fingerprint; applied nativo solo ready+context reportado, cache null y sin maxTokens inventado. Oculta load/cache/thinking y distingue política contexto de lectura nativa. Tipos/bundles host/UI exit0. No captura visual ni nueva inferencia; ver checkpoint12. React Doctor externo rechazado por auto-review por posible transmisión; no reintentar sin demostrar ejecución local segura o autorización. Continuar perfiles nativos Ollama y Ornith; objetivo sigue activo.


## Checkpoint 11

Ollama nativo integrado con definiciones: formato ollama-manifest distingue hash de manifiesto y pesos GGUF. Soporta generación maxTokens/temperature/topP, rechaza controles load/thinking no aplicables. Activación/useInChat resuelven digest; API save actualiza settings PI sin selección global ni carga, y restaura settings si falla persistencia. API real guardó/leyó valores y manifesto, rechazó contexto con400 y /api/ps quedó vacío. UI aún no consume shape nativo; construir editor de generación y perfiles sin asumir compatibilidad de DTO llama/QVAC. Ver evidencia checkpoint11. Objetivo activo.


## Checkpoint 10

PI admite defaults temperature/topP por modelo/override; snapshot inmutable y prioridad de temperatura explícita. TopP solo protocolo resuelto OpenAI completions; no ignorar en otros motores. Falta puente con definiciones/configuración nativa Ollama, no afirmar terminado. No confundir digest de manifest con SHA GGUF al generalizar perfiles. Ver planificacion/evidencias/Base-local-checkpoint10-2026-11-02.md. Herramientas Ollama resueltas en checkpoint9; no reabrir ese diagnóstico.


## Checkpoint 9 — fallo Ollama resuelto

Causa comprobada: PI clamp independiente reducía maxTokens2048 a max_tokens67 con reserva4096 y estimación. onPayload del adaptador PI conserva el límite explícito registrado por Harness; sin límite explícito no altera defaults. No cambia contexto nativo ni provider overflow. Tipos paquete/grafo y bundle local regenerados. Observación completa aprobada: tool/call, tool/result, marcador del archivo leído presente, siguiente respuesta finishReason=stop, Unload devuelve VRAM RTX2050 a567MiB. Evidencia Base-local-checkpoint9-2026-11-02.md y Base-local-ollama-fixed-2026-11-02.json. Títulos y endpoint restaurados en instancia aislada; modelo/servidor descargados/cerrados. No repetir diagnóstico ya resuelto; continuar perfiles/parámetros por motor y Ornith. Builds globales previos al cambio PI; deben integrarlo en entrega final.


## Checkpoint 8

Streaming mínimo nativo también produjo tool_calls válidos: no atribuir el corte a streaming por sí solo. UI muestra requestedMaxTokens y Tag warning ante max-tokens; tipos UI aprobados y bundle recompilado. Falta captura/comparación de cuerpo completo (header 2048 confirmado). Ver planificacion/evidencias/Base-local-checkpoint8-2026-11-02.md. Objetivo sigue activo.


## Checkpoint 7

Build global artifacts aprobado 7/7; check agregado aprobado 2/2. Ver planificacion/evidencias/Base-local-checkpoint7-2026-11-02.md. No repetir esos comandos sin nuevos cambios. Ollama responde pero la petición real de read quedó solo en razonamiento, finish max-tokens con 67 tokens pese a perfil 2048; no hubo herramienta ni marcador. No confundir transporte finished con tool calling funcional. Header real confirma maxTokens=2048; petición directa mínima produjo tool_calls válidos (Ollama-native-tool-diagnostic.json). No diagnosticar causa aún ni acreditar ejecución real de read. Métricas ahora incluyen finishReason/requestedMaxTokens; tipos/bundle host posteriores aprobados. Modelo declara herramientas y thinking; /api/show parameters solo contiene stop. Perfiles/Ornith/QVAC/LM positivo pendientes. Instancia aislada se cerró al terminar.


## Checkpoint 6

Editor QVAC conectado con controles soportados y configuración identificada por sesión/proveedor/modelo. Ollama informa load_duration y contexto nativo desconocido sin sustituirlo. Tipos/bundles pasaron antes de observación. Primer intento falló por CUDA_Host; reintento posterior completó inferencia con contexto nativo 16384: carga 26.255 s, primer output 12.647 s, tasa efectiva 4.008 tokens/s. RTX 2050 642→2940→642 MiB tras Unload. Evidencia JSON actual conserva éxito y primer intento en archivo separado. No acredita tool calling ni perfiles Ollama. Servidor cerrado y listeners aislados ausentes al reanudar. Ver planificacion/evidencias/Base-local-checkpoint6-2026-11-02.md. Build global iniciado con handle 4913: recuperar antes de repetir.


## Checkpoint 5 — configuración QVAC por variante

Host implementado: `engineDefaults.qvac` reutiliza validación y registro existentes; no altera `defaults` de llama.cpp. `/chat/configuration` y `/save` soportan QVAC vía API autenticada. Adaptador aplica contexto/salida/temperatura/top-p, mantiene contexto enviado de cada handle hasta recarga y declara lectura nativa de parámetros no disponible. Consultar no inicia el SDK. Recorrido API aislado observado: persistencia, rechazo de thinking, defaults llama intactos y QVAC unchecked. La definición debe declarar QVAC; una declaración no acredita carga nativa. UI/perfiles todavía llama.cpp-only y carga QVAC con nuevos overrides pendiente. No repetir suites ni cargar modelos para validar solo persistencia.

Evidencia: [checkpoint 5](planificacion/evidencias/Base-local-checkpoint5-2026-11-02.md). Instancia de observación 3082 cerrada; no quedó un handle de comprobación activo.


Base local, checkpoint 4: [registro de motores y LM Studio opcional](planificacion/evidencias/Base-local-checkpoint4-2026-11-02.md). SDK oficial 2.1.0 opcional instalado; no se instaló LM Studio. Driver con selección de GPU por inventario y confirmación de configuración, modelos locales sin LM Link, transporte existente y formulario de conexión/refresh/desconexión. Registro común para motores opcionales; llama.cpp conserva su pool propio. Reinicio recuperó exactamente el perfil guardado; dirección remota rechazada y servidor local ausente produjo aviso en 1,687 s. No hay validación de inferencia LM Studio: 1234 y rutas habituales de instalación vacías. Preparación común añadida para todos los motores, pendiente de medición real. Tipos/bundles finales de paquetes pasan; React Doctor full: 55 archivos, 60/100 y 46 advertencias, sin errores; no comparar con changed anterior. Instancia 3082 cerrada; proceso 3080 no reiniciado. Continuar con parámetros/perfiles por motor, Ornith y comprobación integrada; no declarar completados los seis puntos.

Ampliación explícita del objetivo: incluir modelos de Ornith en AH-FOUNDATION-001 sin sustituir sus seis puntos. [Alcance canónico](planificacion/TASK-PLAN.md): catálogo/variantes/licencias, factory, carga explícita, razonamiento y herramientas, métricas y perfiles; validar una variante viable en RTX 2050 de 4 GB, sin presumir que cabe completamente en VRAM. Ornith es familia de modelos, no motor. El acceso existente al editor ornith-ai no constituye validación de compatibilidad. El enunciado del goal activo no puede editarse con las herramientas de goals disponibles; esta ampliación queda registrada en el plan y el relevo, sin cerrar ni reemplazar el objetivo activo.

Base local, checkpoint 3: [perfiles y recorrido real](planificacion/evidencias/Base-local-checkpoint3-2026-11-02.md). Perfiles llama.cpp con shards exactos, versión/GPU, parámetros efectivos y huella de 32 herramientas; guardar/exportar/importar/restaurar y segunda respuesta completados con Nemotron en RTX 2050, contexto 65536/Q8. Preparación total 51,65 s; nativa 28,53 s; VRAM 507→3315→498 MiB al descargar. Se corrigió interferencia de llamadas auxiliares de título en métricas/perfiles. Instancia separada 3082 cerrada; 3080 original conservada, sin actualización. Tipos y bundles pasan; sin suites ni EXE. Pendientes: generalización por motor, persistencia tras reinicio, LM Studio opcional con selección de GPU resuelta, compilación global y validaciones finales. No atribuir este recorrido a Ollama/QVAC ni afirmar ejecución de todas las herramientas.

Base local, checkpoint 2 del 2026-11-02: [código, comprobaciones y límites](planificacion/evidencias/Base-local-checkpoint2-2026-11-02.md). Editor de configuración y recarga, QVAC con diagnóstico explícito sin workers al consultar status, observador local de stream y panel de memoria/rendimiento. Tipos y bundles host/UI aprobados; React Doctor changed 100/100 sobre cuatro archivos, no prueba todos los nuevos. App en ejecución no reiniciada; sin validación visual/funcional ni instalador. Continuar con perfiles reproducibles, variantes/fuentes por motor, integración opcional LM Studio y validación integrada; las métricas nativas no disponibles siguen marcadas como tales.

Base local en curso, checkpoint 1 del 2026-11-02: [evidencia y siguiente paso](planificacion/evidencias/Base-local-2026-11-02.md). Registro declarativo V1 por SHA-256 conectado a factory y parámetros de generación; endpoints owner-only y consulta de configuración solicitada/aplicada con aviso de recarga. Tipos del paquete y bundle pasan con ejecutables ya instalados; Corepack no obtuvo pnpm por DNS. Sin pruebas funcionales nuevas ni reinicio del servidor. Continuar por UI y variantes/fuentes, diagnóstico, métricas, perfiles reproducibles y proveedor LM Studio opcional. No presentar este incremento como objetivo completo ni como actualización de la app en ejecución.

Artefactos locales implementados el 2026-11-02: [entrega, evidencia y límites](planificacion/evidencias/Artifacts-2026-11-02.md). Herramienta artifact, registro de revisiones SVG/Markdown/HTML y panel Preview/Code/Download. Build completo y tipos finales aprobados; creación y actualización por modelo local y recuperación tras reinicio registradas. Sin suites de tests, instalador o publicación. Revisión visual final limitada porque Work deshabilitó automatización de navegador; no presentar la primera captura SVG en blanco como evidencia del fix. Sesión de demostración conservada.

Preparación de repositorio público completada el 2026-11-02: [entrega y límites](planificacion/evidencias/Repositorio-publico-entrega-2026-11-02.md). La raíz pública sigue siendo `deepseek-harness`; no copiar esta carpeta padre ni sus homes, registros, planificación o payloads privados. Historial upstream completo, sin origin inventado ni publicación. Nuevas fuentes del instalador en `scripts/packaging/windows` con defaults generales; la instalación privada anterior conserva sus preferencias. Compilación completa y tipos aprobados; sin suites de tests ni nuevo instalador.

Fecha: 2026-10-24. El usuario autorizó después del scaffold la ejecución autónoma mediante un swarm. El estado real y la evidencia de cada tarea se conservan en TASK-PLAN.md.

## Empieza aquí

1. Lee las instrucciones AGENTS.md aplicables y este documento.
2. Lee [TASK-PLAN.md](planificacion/TASK-PLAN.md): es la única fuente de estado, asignación, bloqueos y evidencia de las tareas.
3. Lee [FEATURE-PREPARATION.md](planificacion/FEATURE-PREPARATION.md) y la línea base [WBS](planificacion/WBS-Alaira-Harness.md).
4. Abre el prompt de la tarea asignada desde el registro. Si no hay asignación, la siguiente acción propuesta es preparar **1.1**, no implementar todo el WBS.
5. Comprueba el estado real del repositorio y conserva cambios ajenos antes de editar. Si existe `.codegraph/`, consulta CodeGraph primero para localizar o entender código; registra cualquier fallo antes de recurrir a búsqueda directa.

## Estado y límites que deben sobrevivir al relevo

- UI aprobada del 2026-10-25 aplicada en ui-settings-models: modelo por chat primero, Load/Unload reales, etiquetas Tag, motores en filas y preferencias/descargas plegadas. Selección y estado desde `alaira-chat`, no inferidos del default. Evidencia `planificacion/evidencias/Jerarquia-etiquetas-2026-10-25.md`; tipos/bundle/Vite compilados, sin tests nuevos. No confundir workspace actualizado con EXE local.3 antiguo.

- Pesos existentes: ampliada importación GGUF individual/multipartes, búsqueda en carpeta seleccionada, diálogo Windows y reparación de rutas externas con checksum e identidad conservada. Interfaz Añadir y usar por chat; sin copias ni dependencia nueva. Evidencia `planificacion/evidencias/Pesos-existentes-2026-10-25.md`. Sólo workspace y bundles; el EXE local.3 anterior no incluye esto. No iniciar de nuevo Alaira que el usuario cerró para instalar ni ejecutar tests adicionales. El diseño completo de inversión de dependencias sigue en `idea.md`; el registro de motores opcionales del checkpoint 4 constituye un primer incremento parcial.

- Entrega local.3 generada: `dist/Alaira-Harness-0.2.1-rc.3-local.3-Setup.exe` (581.010.712 bytes), NSIS zlib completo, checksum en archivo adyacente y `planificacion/evidencias/EXE-local3-2026-10-25.json`. Sin firma; sin instalación limpia ni tests nuevos. La versión local de 3080 se actualizó. Consultar límites funcionales en Entrega-local3, sin atribuir comprobaciones anteriores al código nuevo.

- Última instrucción del usuario: terminar implementación sin más tests. Local.3 añade Ollama/QVAC persistentes con consultas nativas, cola común, /chat/use, autoacción durable por descarga y blobs multipartes Ollama. Compilación de paquetes/bundles/Vite/C# aprobada; NSIS en curso. Leer `planificacion/evidencias/Entrega-local3-2026-10-25.md`. No tratar evidencias anteriores como validación de este código nuevo. Servidor actualizado ya arrancado en 3080. No volver a lanzar suites por rutina ni demorar la entrega por pruebas que el usuario excluyó.

- Factory solicitada el 2026-10-25: `model-factory.ts` integrada en el adaptador y pool existentes para GGUF/llama.cpp, con parser oficial local, límites por modelo/memoria, GPU RTX 2050 fijada e inferencia antes de registrar validación. Prueba real Load→respuesta→Unload aprobada (36,312 s / 25,644 s; VRAM 140→2958→140 MiB), 89/89 pruebas del paquete. Leer `planificacion/evidencias/Factory-2026-10-25.md`. La factory no implica cierre de Ollama/QVAC, descarga→chat ni instalador; conservar sus pendientes. Verificación global en curso.

- El usuario pidió checkpoints visibles mediante artefactos en este chat. Mantener actualizado el tablero `${USERPROFILE}/.codex/visualizations/2026/10/23/01a16a4b-1eba-7c12-9166-439eea2624f4/alaira-checkpoints.html` al cerrar cada hito significativo y mostrar su referencia inline en la respuesta de ese checkpoint. Numerar los cortes y distinguir motor probado, cierre pendiente, en curso y pendiente; no inventar porcentajes ni presentar el tablero como monitor automático. TASK-PLAN.md sigue siendo la fuente canónica del estado.

- Solicitud vigente del 2026-10-25: Load/Unload explícito por chat. Orden obligatorio P1 controles → P3 medición del contexto 64K/8192 → P2 descargar/usar, multipartes y Ollama → P4 instalador. El contrato, responsables y verificaciones están en AH-CHAT-LOAD-002 de TASK-PLAN.md. La carga automática debe convertirse en un ajuste persistente desactivado por defecto; no confundir la precarga anterior con cumplimiento de los nuevos botones. La selección de chat se conserva tras Unload, pero enviar queda bloqueado hasta Load. Las mediciones de 16K son históricas y no prueban la configuración 64K actual.
- Continuación verificada: P1 pasó el recorrido nativo completo con Nemotron y el GGUF pequeño (recuperación específica Q8→F16), suspensión/reactivación, cambio de chat, fallo y reintento; Unload redujo 2.819 MiB de VRAM en la repetición. Últimas pruebas integradas 22/22. Quedan comprobación agregada final, prueba visual cuando el navegador esté habilitado y partes P3/P2/P4. Los agentes explicit_backend y explicit_chat_ui agotaron cuota; el coordinador conserva responsabilidad de las correcciones restantes, sin asumir que siguen trabajando.

- Corrección visual más reciente del usuario: conservar las bases de UX/UI de Harness; cambiar únicamente la paleta a ALAIRA. No trasladar el layout ni las tipografías de otra app. Esta instrucción prevalece sobre el alcance visual anterior del WBS.
- El usuario levantó la pausa del EXE el 2026-10-24 con «genera el exe». Está autorizado generar y verificar el instalador actual. No implica publicación externa ni firma comercial.
- El usuario autorizó acceso local completo, pero pidió mantener desactivados telemetría y envíos de sesiones. No revertir esta preferencia.
- La implementación y las dependencias necesarias están autorizadas por la solicitud posterior del usuario. No descargar pesos grandes ni reanudar descargas de modelos que había detenido; la interfaz permitirá hacerlo mediante una acción explícita.
- El repositorio de la aplicación está en `deepseek-harness/`. La aplicación base y los cambios previos no equivalen a las modificaciones del WBS.
- La entrada sin cuenta, el plugin local, biblioteca, marketplace y selector tienen implementación y evidencia parcial. Consultar TASK-PLAN.md y evidencias; la presencia de código no acredita todos los criterios del WBS.
- `installer-build/` contiene el empaquetado local autorizado. La entrega vigente y las verificaciones están en `planificacion/evidencias/EXE-2026-10-24.md`; no confundir carpetas de pruebas anteriores con el instalador final de `dist/`.
- La disponibilidad actual de procesos, puertos, motores y modelos debe comprobarse; la URL histórica `http://127.0.0.1:3080/` no garantiza que siga funcionando.
- La guía de marca está en `../ALAIRA/AGENTS.md`; los tokens en `../ALAIRA/apps/website/src/index.css`; el logo original en `../ALAIRA/apps/website/src/assets/alaira-logo.png`; la guía operativa en `../ALAIRA/apps/console/UI.md`. Leer antes de diseñar y conservar los originales.

## Distribución para agentes especialistas

El usuario autorizó explícitamente un swarm autónomo. Se ejecutan áreas en paralelo con archivos de responsabilidad separados; cada tarea conserva un único responsable. El coordinador integra y revisa los cambios compartidos.

| Especialidad | Paquetes | Primera responsabilidad |
| --- | --- | --- |
| Arquitectura y producto | WP-01 | Resolver contratos, alcance y extensiones reales |
| Identidad e interfaz | WP-02 | Marca original, temas y entrada local sin cuenta |
| Integraciones de motores | WP-03 | Capacidades reales de Ollama y QVAC en Windows |
| Almacenamiento y descargas | WP-04 | Rutas elegibles, integridad, reanudación y migraciones |
| Catálogo y datos | WP-05 | Fuentes online, variantes y ranking con procedencia |
| Hardware y evaluación | WP-06 | Inventario privado y estimación con incertidumbre |
| Integración de conversación | WP-07 | Selección, activación y uso real en Harness |
| Calidad y entrega | WP-08 | Regresión y privacidad; empaquetado autorizado el 2026-10-24 |

## Contratos de roles

### planner

entry_criteria: tarea identificada y fuentes de alcance disponibles; puede investigar dependencias pendientes.

steps: inspeccionar código y documentación aplicables; resolver decisiones; fijar archivos, alcance, riesgos, datos de prueba, comandos y resultados esperados. Registrar identidad en assigned_agent.

output_artifacts: bloque canónico preparado y ADR cuando corresponda; prompt concreto sin preguntas críticas ocultas.

handoff_to: implementer, únicamente cuando la preparación y autorización de implementación estén satisfechas.

stop_conditions: información crítica ausente; conflicto de alcance; publicación externa sin autorización. Conservar draft o blocked con causa precisa.

### implementer

entry_criteria: tarea ready, dependencias satisfechas, prompt leído y alcance de implementación autorizado.

steps: implementar la integración real dentro del alcance; preservar configuración y datos existentes; ejecutar las comprobaciones de desarrollo pertinentes.

output_artifacts: archivos reales modificados, resumen de decisiones, comandos ejecutados y rollback concreto.

handoff_to: reviewer; estado needs_review.

stop_conditions: contrato insuficiente, dependencia ausente o necesidad de ampliar alcance. No sustituir soporte real por mocks silenciosos.

### reviewer

entry_criteria: cambio concreto disponible y estrategia de verificación definida.

steps: contrastar cambio con criterios, privacidad, compatibilidad y límites de archivos; verificar que la evidencia no afirme más de lo probado.

output_artifacts: hallazgos con ubicación y severidad, o revisión técnica aprobada con límites explícitos.

handoff_to: implementer si hay correcciones; tester si se resuelven.

stop_conditions: violación de restricciones o dos ciclos de corrección sin resolver. Escalar al coordinador con alternativas; no pedir permiso humano automáticamente.

### tester

entry_criteria: revisión técnica resuelta, entorno y datos de prueba disponibles.

steps: ejecutar criterios positivos, negativos y regresiones pertinentes; usar motor real para acreditar integración. Distinguir pruebas unitarias de evidencia extremo a extremo.

output_artifacts: commands_run con resultado y evidencia mínima en planificacion/evidencias; fallos reproducibles cuando existan.

handoff_to: docs_sync si todos los criterios obligatorios pasan; implementer si fallan.

stop_conditions: fallo obligatorio, entorno no disponible o ausencia de modelo real necesario. Registrar límite, no inventar éxito.

### docs_sync

entry_criteria: revisión y verificaciones obligatorias concluidas con evidencia.

steps: actualizar bloque canónico, instrucciones de uso y decisiones; comprobar enlaces y que la documentación refleje el resultado real.

output_artifacts: entrega trazable, rollback, riesgos residuales y punto exacto de continuación.

handoff_to: coordinador del hito; solo entonces marcar done si cumple la puerta de cierre.

stop_conditions: falta evidencia o la documentación promete una capacidad no comprobada.

## Ejecución directa vigente — 3 de noviembre de 2026

Checkpoint posterior: correcciones confirmadas en `97c5b9a4cb`, smoke en `a1aaf3dea1`, hooks aprobados y árbol limpio. Todos los handles de build/commit de este checkpoint terminaron. Último build:artifacts7/7 pasó; build:check2/2 pasó antes de la revisión final interna del payload. Tests finales pi-ai3/3 y host factory/QVAC/view-opened pasados. La comprobación agregada final se hará con contratos03/04 al cerrarG0; no repetir ahora toda la compilación sin cambios adicionales. Reanudar WP0.3/0.4; reutilizar tipos LLM, SubagentProvider/Run, NamedEntries de dsh-scope y deadline/timeoutOf de dsh-timeout. No reactivar subagentes. El párrafo inferior conserva el registro anterior y sus handles ya terminales.

El usuario pide continuar sin subagentes y autoriza que este agente implemente directamente; prevalece sobre instrucciones históricas de manager sin código/Luna. Snapshot completo en `alaira/main`: `2b6f6945ab` + `7d10d08da4`, hooks normales aprobados. Tras recuperar el snapshot, la compilación encontró APIs de muestreo/despacho incompletas y valores opcionales mal estrechados; las correcciones directas están pendientes de commit. `build:artifacts` pasó7/7; `build:check` sigue observado mediante handle52163 hasta obtener resultado terminal. Pruebas focalizadas de factory/QVAC pasaron y despacho pi-ai3/3 pasó tras usar la lectura real del payload. Smoke nativo pasado en RTX2050 con home nuevo: carga45,3s, respuesta20,3s, contexto efectivo32768 de65536 solicitado, VRAM431→3267→431MiB. Evidencia sanitizada: `planificacion/evidencias/G0-native-2026-11-03.json`. Puerto cerrado, lockGPU liberado y ningún llama-server restante observado. G0 todavía exige WP-0.3/0.4; no modificar lanes ajenos ni reclamar G1–G4. Reanudar desde resultado de build:check, commit acotado de correcciones y contratos del kernel reutilizando los tipos upstream de LLM/subagent.

## Cómo entregar el trabajo

Actualizar el bloque de la tarea en TASK-PLAN.md, sin crear otro registro de estados. Registrar estado, responsable, archivos, comandos y resultados, revisión, decisiones, bloqueos y resume_from. Si otro agente toma el control, cerrar explícitamente la propiedad anterior antes de asignar la nueva.

Usar este mensaje al relevar:

```text
Tarea: <ID> / rol: <rol>
Resultado verificado: <hechos>
Archivos cambiados: <rutas>
Verificaciones ejecutadas: <comando, resultado y evidencia>
Decisiones y bloqueos: <IDs y causa; ninguno si corresponde>
Rollback: <pasos limitados al cambio propio>
RESUME_FROM: <siguiente acción concreta>
Siguiente rol: <rol>
Restricciones vigentes: telemetría apagada; EXE autorizado el 2026-10-24; sin descargas no solicitadas.
```

Los campos del ejemplo son una plantilla, no evidencia ejecutada. No almacenar secretos, conversaciones ni información personal en los documentos de relevo.



