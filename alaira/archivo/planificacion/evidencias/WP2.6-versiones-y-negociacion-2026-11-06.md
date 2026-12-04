# WP2.5 / WP2.6 — Versiones y negociación ACP

Fecha: 6 de noviembre de 2026, Costa Rica. Base: 2e125d4d2f. Commit 2dd5e12c33 con hooks normales aprobados, sin push. Entrega parcial; no cierre G2 ni habilitación de CLI.

## Estado observado

| Proveedor | Paquete instalado | Ejecutable observado | Integración y límite real |
|---|---|---|---|
| Codex | @openai/codex 0.153.4 | codex-cli 0.153.4 por wrapper local --version | Wire app-server existente; el dato de versión no certifica tarea, cuenta o confinamiento |
| Claude Code | @anthropic-ai/claude-agent-sdk 0.3.263 | No comprobado | SDK instalado no equivale a versión CLI ni capacidad certificada |
| Cursor | No se inspeccionó instalación privada | No comprobado | ACP documentado; authenticate con cursor_login requerido en su flujo; no integrado ni activado |
| OpenCode | No se inspeccionó instalación privada | No comprobado | ACP documentado; adapter real/versiones/confinamiento no certificados |

SDK compartido ACP instalado: 1.4.0. PROTOCOL_VERSION leído de esa librería: 1. Los tres números (SDK/protocolo/producto) se registran por separado. Reporte estructurado: [WP2.6-versiones-2026-11-06.json](WP2.6-versiones-2026-11-06.json). El probe de Codex emitió avisos de mantenimiento arg0 bloqueado por permisos; no se contó como verificación de ausencia de lecturas privadas o de estado de cuenta. No se lanzó una tarea comercial ni se efectuó una solicitud de validación de cuenta.

## Corrección implementada

El cliente ACP antes ignoraba initialize.protocolVersion y pasaba a session/new. Ahora exige la versión soportada por la librería montada. Si el servidor negocia otra versión, falla en initialize/category protocol y recorre su rollback antes de publicar o enviar una tarea. No se implementó autenticación ni se declararon compatibles Cursor/OpenCode por compartir ACP.

Se corrigió la descripción de aislamiento del README: un runtime/proceso separado no demuestra aislamiento de archivos/red. Se añadió guía de actualización EN/ZH para la nueva validación, sin tocar permisos, configuración del usuario o cuentas.

## Verificación

Tres casos seleccionados con procesos Node de fixture reales pasaron: versión soportada termina con respuesta; versiones 0 y 999 se rechazan y se confirma salida del proceso antes de regresar. 67 casos fuera de selección, no declarados aprobados. Los mensajes son sintéticos declarados; estos procesos reales NO son una CLI comercial ni un modelo real.

Lint focalizado y validación de guías aprobados; pares registrados. Tipos host y hooks normales aprobados; bundle final 19,19 kB aprobado; worktree limpio. No se repiten GPU ni descargas; RTX2050 y telemetría/envíos apagados conservados. RC aplazado y DeepSeek excluido.

## Fuentes y siguiente integración

Fuentes oficiales abiertas el 6 de noviembre de 2026: [Codex app-server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md), [Cursor ACP](https://cursor.com/docs/cli/acp), [OpenCode ACP](https://docs.opencode.ai/docs/acp/). Estas fuentes definen una ruta de integración, no son evidencia de compatibilidad local. La fuente actual del cliente genérico se comprobó: initialize → session/new, sin authenticate.

Siguiente: agregar el intercambio opcional y explícito de autenticación ACP si el backend lo requiere; no abrir flujos de login ni reutilizar cuentas automáticamente. En paralelo, admisión/confinamiento OS, versiones por producto y límites acumulados siguen siendo requisitos para habilitar AgentDriver reales. WP2.5/WP2.6/G2 abiertos.

## Rollback

Revertir únicamente el commit de esta entrega y reconstruir subagent-acp conserva el transporte/wrapper común de los commits anteriores. La guía describe el comportamiento anterior sin recomendar saltar validación como solución de compatibilidad. No borrar perfiles, homes, sesiones ni pesos.
