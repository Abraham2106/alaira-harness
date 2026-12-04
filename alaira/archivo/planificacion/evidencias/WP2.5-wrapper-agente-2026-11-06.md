# WP2.5 — Wrapper de agente sobre el runtime gestionado

Fecha: 6 de noviembre de 2026, Costa Rica. Base: c705f76cc3. Implementación directa. Commit 2e125d4d2f con hooks normales aprobados, sin push. Entrega parcial de WP2.5, no certificación de CLI ni cierre G2.

## Implementación

RoutedAgentDriver en packages/alaira/kernel-contracts conecta un backend one-shot ya registrado a SubagentRuntime.startActivation. No llama provider.start directamente ni introduce eventos de sesión alternativos. La operación existente conserva validación de padre exacto/vivo, capacidades, esquema, profundidad, catalogación y lifecycle. El wrapper captura nombre/identidad/capacidades, exige una función de admisión de host sin default, vuelve a comprobar la identidad tras la admisión y usa delivery caller.

Su propietario distingue inicio pendiente, activation obtenida y limpieza confirmada. Combina cancelación del caller y del driver. Si la cancelación vence antes de publicar el handle, espera su dispose antes de rechazar. Un fallo de limpieza de una activation obtenida no se descarta como un simple error de inicio: permanece retenido y hace fallar el cierre/retirada del registro. El resultado completado no libera recursos por sí mismo; el dueño debe esperar dispose. La limpieza es memoizada, incluso si falla. Los rechazos de infraestructura se conservan; cancelación produce fallo tipado sin divulgar su motivo.

Los fallos previos a obtener una activation mantienen la obligación de limpieza del runtime upstream. El callback de admisión pertenece a un host confiable y debe aportar policy/versiones/confinamiento reales; el wrapper no los simula ni los acredita. No se publica automáticamente ningún proveedor CLI en perfiles shipped o en el perfil privado del usuario. No hay nuevo ejecutable, permiso, cuenta, dependencia o descarga de pesos.

## Evidencia y alcance

Siete casos focalizados pasaron sobre límites de runtime sintéticos: entrega por el runtime y sin llamada directa al provider; denegación/pre-cancel; reemplazo de provider durante autorización; carrera cancelación/publicación con limpieza; fallo de limpieza antes de publicar; retención del registro tras fallo publicado; cierre de nueva admisión. No son una prueba de padre vivo real, OS, GPU o versión CLI. Esas garantías son del runtime/proveedor y requieren composición y evidencia separadas.

Tipos host y de paquete, lint focalizado y pares EN/ZH aprobaron. Hooks normales aprobados. Bundle final 11,23 kB aprobado; worktree limpio. README EN/ZH explica contrato y límites. Este cambio no declara el contrato CLI entero como completado: faltan versiones/capacidades nativas, normalización/fixtures de cada producto, presupuesto acumulado, admisión cualificada y confinamiento observado. Las CLIs continúan sin habilitar por esta entrega.

## Rollback

Dejar de instanciar el helper o revertir únicamente el commit de esta entrega y reconstruir kernel-contracts. No retirar manualmente registros con limpieza fallida: diagnosticar y confirmar liberación con su propietario primero. No borrar sesiones, perfiles, homes ni pesos. RC aplazado, DeepSeek excluido, RTX2050 y telemetría/envíos apagados conservados.
