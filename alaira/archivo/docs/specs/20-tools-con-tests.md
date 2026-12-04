# 20 — Tools de userland con tests y permisos

Estado: borrador. El runtime de tools existe; el proceso de incorporación declarativa propuesto aún no existe.

## 1. Objetivo
- Fijar requisitos para editar o crear tools de userland sin cambiar policy ni bypass del executor.
- Exigir tests funcionales, presentación adecuada y permisos declarados antes de exponer una tool.
- Hacer que permisos efectivos se decidan en operación, no por omisión de schema.

## 2. Estado actual con fuentes y símbolos
- `packages/core/tools/src/index.ts` ofrece `ctx.tools`, schemas y ejecución; `packages/core/tools/tests/tools.spec.ts` ejercita `tools/pre-execute` y `tools/post-execute`.
- Hay tests de tool por paquete, por ejemplo `packages/skill/tool-workspace-dependencies/tests/tool-workspace-dependencies.spec.ts`.
- `packages/interaction/permission-presets/src/index.ts` configura permisos de sesión; el diagnóstico 00 identifica que falta una matriz declarativa de permisos por tool.
- Existencia de pipeline y tests no demuestra el requisito futuro de aceptación por candidato.

## 3. Alcance y exclusiones
- Definir descriptor de tool: propósito, argumentos, efectos, permisos, límites, salida y presentador.
- Requerir pruebas de éxito, entradas inválidas, denegación, cancelación y límites por cada efecto.
- No editar `core/tools`, policy, aprobación, sandbox, tool executor ni herramientas privilegiadas desde userland.
- No aceptar herramientas de red, shell, filesystem externo o procesos sin clasificación y controles explícitos.

## 4. Dependencias
- Requiere 03 (tool interface), 07 (policy), 17 (superficies) y 14 si modifica contexto visible.
- 19 versiona descripciones y 21 puede interceptar herramientas por eventos existentes.
- 27/28 consumen solo tools que pasaron revisión y verificación.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: `ToolDefinition`, `ctx.tools.register/execute`, `presentCall` y eventos del pipeline.
- Propuesto: `UserlandToolManifest` con `effectClass`, `requiredPermission`, `timeout/size limits`, `testRefs` y `presentation`.
- Validador inspecciona descriptor y contrato de salida; executor existente aplica autorización efectiva para cada llamada.
- La presentación no reemplaza ni concede permiso; el permiso se resuelve contra identidad/origen de tarea.

## 6. Flujo y estados
- Candidato declara tool y tests; validador comprueba schema, clasificación y declaración de efectos.
- Tests corren aislados con fixtures y permisos mínimos; cualquier side effect no declarado falla.
- Tool aprobada se registra como revisión del perfil; cada llamada pasa por policy/executor y queda en log permitido.
- Estados: `proposed`, `tested`, `reviewed`, `available`; llamada denegada no se convierte en éxito.

## 7. Seguridad y recursos
- Denegar por defecto clases de efecto desconocidas; acceso remoto, shell y filesystem requieren política y aprobación existentes.
- Validar argumentos en frontera JSON/modelo; limitar bytes completos de entrada y salida, tiempo, fanout y procesos.
- Tools no reciben tokens de provider ni acceso al split sealed.
- Ejecutar en aislamiento 17; controlar efectos indirectos de subprocess/network y limpiar recursos en `finally`.

## 8. Persistencia y compatibilidad
- Versionar descriptor, tests y presentador junto a la revisión Git de tool.
- Perfil fija digest de tool y metadata de permisos; schema incompatible exige nueva revisión.
- No persistir secretos en descriptor, fixtures, resultados o logs; redactar datos sensibles en reportes.
- Una versión removida permanece en el historial pero no se activa por fallback.

## 9. Fallos, cancelación y recuperación
- Falla de tests o permiso denegado deja tool no disponible; no degradar a permisos más amplios.
- Cancelación aborta llamada y tareas hijas; timeout produce error estructurado y libera recursos.
- Si registro cae a mitad, el perfil sigue apuntando a versión previa hasta commit confirmado.
- Efecto externo incierto se reporta como resultado indeterminado y nunca se reintenta automáticamente.

## 10. Aceptación positiva y negativa
- Positiva: tool pura con schema, tests positivos/negativos, salida/presentador y permisos mínimos puede entrar en perfil.
- Negativa: permiso ausente, efecto no declarado, test faltante o límite superado bloquea registro.
- Negativa: llamada directa por ruta alterna también es denegada por executor; ocultar schema no basta.
- Negativa: descripción de tool que pide autoridad no cambia `permission-presets` ni policy.

## 11. Verificación y rollback
- Ejecutar pruebas con Loader/composición Cordis real, doble solo para servicios externos y fixtures deterministas.
- Afirmar efecto esperado y rechazo por executor para cada clase peligrosa; probar cancelación y límites completos.
- Rollback cambia manualmente a revisión previa; conserva ledger y efectos externos inciertos para auditoría.
- No hay aceptación de implementación ni tests nuevos ejecutados en esta preparación.
