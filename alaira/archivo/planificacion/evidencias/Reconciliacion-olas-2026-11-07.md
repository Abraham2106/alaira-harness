# Reconciliación de avances y pendientes — 7 de noviembre de 2026

Revisión documental y de código sobre `alaira/main`, HEAD `115128581d`. No se ejecutaron nuevas pruebas, modelos ni compilaciones en esta revisión. El cambio previo de `scripts/alaira-api-web-smoke.mjs` se conserva sin integrar ni revertir.

## Lo que ya estaba entregado

| Entrega | Evidencia existente inspeccionada | Alcance real |
|---|---|---|
| Auditoría operativa local | `Cierre-local-seguridad-auditoria-2026-11-04.md`, `Audit-integracion-web-2026-11-04.json`; fuente `packages/alaira/audit/src/index.ts` | `status`, reconciliación sin replay, exportación local exclusiva; decisiones/resultados del pipeline local. El modelo de ese smoke es sintético. |
| Seguridad restrictiva de evaluación | Misma entrega; fuente `packages/alaira/tool-policy/src/index.ts` | Principal no-owner sin proveedor no se admite; ausencia de autoridad no se convierte en acceso local. |
| Aislamiento CPU | `Ola1-Docker-Ola2-runs-2026-11-05.md`, `Ola2-isolation-tests-2026-11-05.json` | Runner Docker real, límites y negativos; informe histórico con 60 casos aprobados. No ejecución de modelos. |
| Ejecución CPU durable | `Ola2-run-durable-live-2026-11-05.json`; fuentes `task-suite/src/runs.ts` e `isolation.ts` | Contenedor completado y eliminado, verifier pass, SQLite reabierta; `modelInvoked:false`, `baseline:false`. |

La respuesta previa que proponía volver a completar la auditoría local era incorrecta. Las specs 07/08 tenían frases históricas que negaban toda verificación; se corrigen conservando los límites.

## Lo que falta conectar

El recorrido pendiente es: solicitud de evaluación autenticada por el host → autoridad efímera de evaluación → herramientas permitidas ejecutadas exclusivamente dentro del rango aislado → decisión y resultado correlacionados en auditoría → cancelación/revocación con limpieza observada. El runner actual recibe scripts del host; no intercepta herramientas de un Agent ni autoriza sesiones generales. No registrar una admisión genérica que termine concediendo herramientas del host.

Esta conexión pertenece a la seguridad de WP1.3 y consume el executor/runs de WP2.3 y la batería WP2.7. No requiere volver a implementar el ledger ni volver a comprobar la conversación local aceptada por el usuario. Sus criterios mínimos son rechazo de origen falsificado, rechazo de tool no mediada, revocación antes de despacho, fallo de auditoría antes del efecto y cancelación con resultado incierto conservado para reconciliación. La evidencia de contenedores ya existe; la integración del agente aún no.

## Ubicación de QVAC y puertas

La validación reciente de QVAC es WP2.2 (Ola 2). El recibo `WP2.2-QVAC-native-2026-11-07.json` registra generación/cancelación/Unload nativos positivos y cierre del perfil fallido; no es un PASS completo. Queda apartada mientras se resuelve la conexión anterior. No ampliar el SDK ni reemplazar su implementación en este checkpoint.

G0 conserva su aceptación previa. G1 original sigue abierta: RC aplazado y DeepSeek oficial excluido por el usuario; no borrar esos criterios históricos ni prometer cierre total. G2–G4 siguen abiertas. No se asignan porcentajes nuevos a partir de esta revisión. Telemetría y envío de sesiones siguen apagados; no se reinició la app del usuario ni se usó su GPU.
