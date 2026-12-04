# 16 — Adaptadores de agentes CLI

Estado: borrador de preparación; depende de 15 y G0/G1. No acredita validación live.

## Revisión de implementación — 6 de noviembre de 2026

Paquete Codex 0.153.4 y respuesta del ejecutable local codex-cli 0.153.4 observados; no equivalen a validación de tarea/seguridad. SDK Claude 0.3.263 instalado, CLI no verificado. SDK ACP 1.4.0 y protocolo 1 son hechos diferentes de la versión de producto. Cursor y OpenCode documentan ACP; Cursor requiere authenticate en el flujo documentado, ausente en nuestro cliente genérico. No se inspeccionaron cuentas ni se activaron esos proveedores.

El cliente ACP ahora rechaza una versión negociada no soportada antes de session/new. Tres casos con procesos de fixture reales verificaron aceptación/rechazo/limpieza; no acreditan una CLI comercial. Ver [matriz y límites](../../planificacion/evidencias/WP2.6-versiones-y-negociacion-2026-11-06.md). WP2.6 y G2 continúan abiertos.

Intercambio opt-in posterior en d80aa9cd14: subagent-acp soporta authMethod explícito/anunciado y authenticate antes de session/new; cinco casos con fixtures de proceso pasaron. No representa login real ni habilitación de Cursor/OpenCode. [Evidencia](../../planificacion/evidencias/WP2.6-authenticate-optin-2026-11-06.md).

## 1. Objetivo
Mapear Claude Code, Codex, Cursor y OpenCode al contrato de agente 15 usando adaptadores nativos y capacidad/versión observada, sin confundirlos con modelos locales/remotos.
El registro debe distinguir integración soportada, experimental, ausente e incompatible.
Solo un estado soportado habilita ejecución desde la selección del usuario.
Un adapter experimental requiere una acción explícita del usuario y aviso de limitación.

## 2. Estado actual (archivos/símbolos verificados)
- `subagent-claude-code/src/index.ts`: proveedor de una pasada por Agent SDK y `ctx.subprocess`.
- `subagent-codex/src/index.ts`: proveedor de una pasada por Codex `app-server --stdio`.
- `subagent-acp/src/index.ts`: transporte ACP genérico con permisos y capacidades limitadas; OpenCode real no está validado.
- `00-estado-actual.md`: Cursor falta; OpenCode solo figura como proveedor de modelo en catálogo y ACP posible NO VERIFICADO con OpenCode.
- Claude/Codex actuales son `SubagentProvider` de una pasada; no se afirma por ello soporte para reanudación durable.
- Las capacidades de permisos difieren entre proveedores y deben aparecer junto a cada opción disponible.
- Claude y Codex se mantienen registrados por sus wrappers actuales mientras se migra el seam.

## 3. Alcance/exclusiones
Adaptadores incrementales para los cuatro productos si el protocolo está disponible y permitido. No instalar CLIs, crear cuentas, inventar flags, ni afirmar que ACP equivale a integración nativa.
No interceptar perfiles/sesiones locales del usuario para detectar autenticación.
No añadir dependencias o ejecutables a las workspaces sin el gate de dependencias del manager.
Cursor y OpenCode se mantienen visibles como no disponibles si eso ayuda a explicar el roadmap.

## 4. Dependencias
Requiere contrato/parser común de 15 y `AgentDriver` de G0. Policy de G1 aplica por origen y herramienta. Cada adaptador requiere evidencia de versión y documentación oficial antes de declarar soporte.
Verificar matriz de herramientas antes de habilitar cada producto y por versión detectada.
Para documentación oficial, registrar URL de versión del producto consultada en la revisión de implementación.
Los resultados de pruebas se vinculan a versión detectada y plataforma soportada.

## 5. Modelo/interfaces propuestas vs existentes
Existente: `SubagentProvider`, `SubagentCapabilities`, wrappers Claude/Codex y ACP. Propuesta: tabla declarativa por adapter: producto, versión detectada, protocolo, capacidades, permiso, cancelación, reanudación. Versión `unknown` no se normaliza como compatible; Cursor/OpenCode son `unsupported` hasta inspección de fuente oficial y pruebas.
Una capacidad compartida solo se anuncia si el adaptador la implementa y sus pruebas negativas verifican el rechazo contrario.
No derivar compatibilidad por similitud del nombre del comando o formato JSON.
La matriz es declarativa pero el gate de soporte exige prueba del camino de ejecución.
Registrar si el proveedor ejecuta tool calls localmente o delega la acción en su runtime.

## 6. Flujo/estados
Seleccionar proveedor → comprobar ejecutable/versión sin iniciar tarea → resolver capacidades/permiso → iniciar sesión → parsear eventos comunes → cancelar y liberar. Solo publicar opciones que el adapter comprueba. Reanudación es `unsupported` salvo soporte explícito y persistencia de identidad confirmado.
El chequeo de versión usa una invocación documentada, acotada y sin prompt de tarea.
Si detectar la versión requiere conexión a red, se deja como desconocida en modo sin red.
No guardar paths privados del binario en evidencia compartida.

## 7. Seguridad/recursos
`ctx.subprocess` administra lifecycle del rango iniciado, no prueba confinamiento contra lectura/red ni ejecución de tools del CLI. Exigir policy G1 outer-host y provider OS con aislamiento observado. Permisos nativos del producto no sustituyen ni bypassean G1.
No reusar sesión local ni leer perfiles/tokens/bases privadas. UI muestra diferencias de permiso; por versión, probar que cambiar flags/modo no escapa policy. Sin confinamiento suficiente/live evidence, estado `unsupported`, sin launch.
Cerrar proceso/rango bajo deadline/grace acotado y verificar ausencia; si queda vivo, no liberar GPU/workspace y marcar quarantine. No permitir cambio de permiso durante run.

## 8. Persistencia/compatibilidad
Registrar adapter y versión/protocolo en metadata de ejecución, junto con procedencia de capacidad. No guardar credenciales. Protocolos cambiantes requieren fixtures nuevos y mantener los anteriores versionados.
Las versiones de protocolo y producto se guardan separadas del nombre amigable de UI.
Una modificación de permisos efectiva queda registrada en la auditoría G1.
Las revisiones pasadas conservan la versión real usada aunque cambie la configuración después.

## 9. Fallos/cancelación/recuperación
Fallo de detección deja adapter no disponible sin spawn de tarea. Si proceso muere tras emitir resultado parcial, run queda incierto. Cancelación y limpieza usan API propia integrada con `ctx.subprocess`; recuperación solo si se puede reanudar de forma verificable.
Un cambio de versión entre start y resume obliga a nueva negociación o rechazo explícito.
Los resultados parciales no se presentan como resultado final satisfactorio.
Un timeout del adaptador comunica si la terminación del proceso fue confirmada.

## 10. Aceptación positiva/negativa
Positiva: Claude/Codex fixtures conservan protocolo; live solo si G1 outer policy y provider OS pasan negativos por versión. Cursor/OpenCode solo se habilitan con versión/capacidad y sandbox confirmados. Negativa: CLI no bypassea G1 con su modo/flags nativos, no accede fuera del scope ni deja child vivo; sin provider/evidencia => `unsupported`.
Versión desconocida falla cerrado; ACP no valida OpenCode live. No inferir permisos/reanudación ni aceptar CLI inesperada; errores auth no revelan env.

## 11. Verificación/rollback
Fixtures/versiones prueban parsing solamente. Live requiere prueba no-bypass G1, aislamiento OS y terminación/ausencia observada; usar instalación/cuenta existente, sin nuevos secretos. Sandbox Windows ACL de writes no prueba lectura/red/proceso ni certifica CLI.
Registrar provider OS, versión y negativos. Garantía o evidencia faltante => `unsupported`. Rollback evita launches futuros y preserva historial.
El test de no-bypass intenta tanto una operación CLI directa como una operación anidada lanzada por el agente.
Un modo interactivo que no pueda sujetarse a la policy Host queda oculto para uso remoto.
