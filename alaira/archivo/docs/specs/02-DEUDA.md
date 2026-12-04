# 02 — Registro de deuda

Estado: borrador; fuente inicial D1–D11 en `00-estado-actual.md`.

## 1. Objetivo

Mantener un registro verificable de deuda aceptada, con impacto, dueño, acción y condición de cierre.
Evitar que una deuda se confunda con trabajo completado o que la evidencia histórica sustituya estado actual.

## 2. Estado actual con archivos/símbolos verificados

Inspección directa 2026-11-03: `deepseek-harness` HEAD `2b6f6945ab` y status tracked/untracked pendientes; WP-0.1 permanece parcial.
`docs/specs/00-estado-actual.md` documenta D1–D11; D1 snapshot, D2–D3 acoplamiento de motores y D4 telemetría.
D5 policy amplia por defecto; D6 cambios upstream; D7 gates de paquetes; D8 durabilidad; D9 smoke; D10 EOL; D11 persistencia de revisiones.
`planificacion/TASK-PLAN.md` es registro canónico de ejecución; no se comprobó sincronización automática.
Las especificaciones 01–29 asignan responsables potenciales de resolver parte de esa deuda.

Deuda observada posterior por el agente principal:

| ID | Observación y evidencia | Estado / cierre |
| --- | --- | --- |
| D12 | Gates README globales incluyen deuda previa de Summary/Model Experience en UI y host-local-models; no declarar el corpus verde por checks acotados. | Abierta, owner principal; cerrar sobre corpus completo tras reparación de sus dueños, sin ampliar este cambio de drivers. |
| D13 | verify-cordis-config rechaza apps/cli/tests/profiles/acp/cordis.yml: Gitmode120000, checkout Windows contiene literalmente el destino del symlink. Archivo sin cambios propios. Log .runtime/wbs-w1-driver-config.log. | Abierta, owner principal, portabilidad de fixture; no reducir corpus ni afirmar gate global pasado. |
| D14 | El contexto antes llamado efectivo provenía del perfil configurado; no se leía n_ctx de /props. Errata en planificacion/evidencias/Correccion-contexto-readback-2026-11-03.md. | Resuelta en175398ed45: parser/readback y31casos pasados; W1-native-context-readback-2026-11-03.json acredita65536 nativo/RTX2050/Unload. Preservar reportes históricos con corrección de interpretación. |
| D15 | verify-md-links detecta anchors de README ausentes en ocho enlaces de docs/user/develop/basic y docs/user/guide; ninguno pertenece a la nueva guía o a kernel-contracts. Log .runtime/wbs-w1-driver-doc-links.log. | Abierta, owner principal, higiene de documentación antes de publicación; no declarar gate global verde ni ocultar esos enlaces. |

## 3. Alcance y exclusiones

Incluye formato de registro vivo y reglas de actualización desde evidencia revisable.
Excluye duplicar cada tarea de implementación, métricas ficticias o fecha/owner no aceptados.
No se da por resuelta una deuda por tener código parcial, pruebas fake o cambio sin integración.

## 4. Dependencias

Depende del diagnóstico 00 y de decisiones sobre ubicación/procedencia de documentos.
Cada fila enlaza a una spec de resolución o se marca explícitamente como aceptada sin plan.
El estado canónico de entregas sigue en TASK-PLAN; este registro describe deuda técnica, no puertas.

## 5. Modelo e interfaces: propuestas frente a existentes

Existente: diagnóstico tabular D1–D11 y TASK-PLAN con bloques por tarea y campos de evidencia.
Propuesta: fila con ID, observación verificable, impacto, dueño, spec, estado, evidencia y criterio de cierre.
Estados propuestos: abierta, aceptada, en resolución, resuelta, reabierta; no inferirlos por ausencia de reporte.
Propuesta: enlaces relativos estables a archivo/símbolo y evidencia; sin nuevo servicio o base de datos.

## 6. Flujo y estados

Crear fila solo tras observar problema o decisión aceptada; no usar hipótesis como hallazgo.
Asignar spec responsable y criterio observable; una deuda sin plan queda visible como pendiente de decisión.
Actualizar a en resolución al integrarse trabajo con dueño; conservar evidencia previa.
Cerrar solo cuando revisión confirma aceptación y las negativas asociadas pasan; si reaparece, reabrir con nueva evidencia.

## 7. Seguridad y recursos

No registrar tokens, prompts, rutas privadas, logs completos ni datos de sesión en descripciones.
Referenciar solo evidencias sanitizadas y preservar atribución/licencias de componentes upstream.
No enlazar a homes o fixtures que contengan credenciales; redactar identificadores antes de agregar evidencia.

## 8. Persistencia y compatibilidad

Markdown legible en control de versiones; IDs estables y filas no se eliminan al resolverse.
Cambios de esquema deben conservar columnas previas o documentar migración del índice.
TASK-PLAN y WBS mantienen responsabilidades distintas; evitar un estado paralelo que compita con ambos.

## 9. Fallos, cancelación y recuperación

Si evidencia no puede comprobarse, marcar NO VERIFICADO y conservar deuda abierta.
Si dos fuentes discrepan, enlazar ambas y resolver con dueño; no reescribir retrospectivamente resultados.
Si una fila se duplica, consolidar preservando IDs o alias para que los enlaces no se rompan.

## 10. Aceptación positiva y negativa

Positiva: D1–D11 se pueden rastrear desde diagnóstico a responsable/spec y a criterio de cierre.
Positiva: estado refleja evidencia actual y permite reabrir deuda sin borrar historial.
Negativa: rechazar deuda sin dueño/spec si hay resolución definida en índice; marcarla explícitamente si no.
Negativa: rechazar “resuelta” basado en commit no integrado, test sintético o status sin evidencia.

## 11. Verificación y rollback

Revisar enlaces, IDs únicos y coherencia con TASK-PLAN e índice tras cada actualización.
No hay herramienta ni validación automatizada observada; esta spec no acredita sincronización ni cierre D1–D11.
Rollback: restaurar solo el bloque documental propio, conservando filas/evidencia ajenas y enlaces históricos.
