# Auditoría local de denegaciones antes del body

Fecha local: 3 de noviembre de 2026. Base dc98928b17. RC continúa aplazado y desactivado. Cambio directo y acotado en ToolPolicy, sin modificar core/tools, UI, motores ni la zona propuesta a WP2.7faseA.

Integración: e156566928, árbol limpio y hooksnormales aprobados. Programa focalizado TypeScript de los fixtures también pasó después del cambio. Todos los handles propios de verificación/commit terminales. No publicar remotos ni repetir checks sin cambios adicionales.

## Cambio y evidencia

Se reutiliza tools/post-execute, que ya es un waterfall esperado por el pipeline. Si una llamada termina denegada por un pre-policy anterior o el guard final y no tiene outcome auditado, se registra decision/outcome correlacionado antes de retornar ese post-execute. Se conserva el operationId de un permiso existente. Un WeakSet del objeto de ejecución marca únicamente outcomes confirmados y evita duplicaciones sin retener ejecuciones terminadas.

27 casos pasados en Policy/Loader (7,29s), incluidos bypass de pre-policy hacia allow bloqueado por el guard, denegación previa por otro plugin, ausencia de ejecución del body y correlación del audit. Casos normales y de fallo de audit previos siguen pasando; no se aflojaron permisos para hacerlos pasar. Tipos del paquete, lint focalizado, bundle y par documental pasaron. No cloud/GPU/smoke nativo repetidos por esta rama, ni nuevas credenciales o envíos.

La notificación tools/result sigue siendo síncrona y no se usó para fingir persistencia esperada. Resultados tempranos que no atraviesan post-execute, o plugins confiables que cortan ambos listeners, siguen siendo un residual explícito. No se acredita cobertura total ni G1completa; no se modifica el loop para ocultar esa limitación.

## Configuración e integración pendiente

La inspección confirmó que Settings deriva formularios solo de campos volatile y no hay página genérica distribuida para las políticas API actuales. Se conserva por ahora el mecanismo existente de configuración de perfil, sin inventar una pantalla que no existe. Un probe local descartó envolver volatile bajo un transform raíz: Cordis lo rechaza por carecer de ruta fija; no se incorporó ese código al producto. La futura integración debe conservar validación atómica de tarifas, límite y providers, sin convertir un error de configuración en una autorización implícita.

Siguiente: configuración API utilizable y despliegue/inventario explícito de policy/audit local con pruebas de la UI pertinentes; sin retomar RC ni repetir llamadas cloud aprobadas. G1original y G2–G4 continúan abiertas. Rollback limitado a este listener y tests/docs, manteniendo la política de rechazo y datos auditados anteriores.
