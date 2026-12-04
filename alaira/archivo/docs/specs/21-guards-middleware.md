# 21 — Guards y middleware de userland

Estado: borrador; hay guards upstream, pero la superficie editable necesita clasificación y aislamiento.

## 1. Objetivo
- Permitir proponer guards de userland para límites de bucle, recuperación tras error y cierre de turno.
- Integrarlos en eventos Cordis existentes y conservar prioridad de guards de seguridad/kernel.
- Evitar que un guard editable anule policy, aprobación o enforcement de 17.

## 2. Estado actual con fuentes y símbolos
- Guards existentes: `packages/guard/repeat-tool-reminder/src/index.ts` escucha `agent/pre-step` y `tools/post-execute`; `packages/guard/timeout-policy/src/index.ts` gestiona límite de ejecución de tools.
- `packages/core/agent/src/runtime-types.ts` declara `agent/pre-step` y `agent/turn-stopping`; `packages/core/tools/src/index.ts` contiene el pipeline de tools.
- `packages/experimental/hook-protocol/src/index.ts` y hooks externos son mecanismos presentes, no permiso para editar cualquier middleware.
- No hay catálogo de guards editable por perfil ni contrato completo de precedencia (diagnóstico 00, §2).

## 3. Alcance y exclusiones
- Declarar guard con eventos permitidos, orden, estado local, presupuesto y efecto observable.
- Cubrir detección de loops, reintentos limitados, recovery sugerido y condición para concluir turno.
- Excluir cambios a policy, sandbox, autorización, límites máximos, executor y guard de evaluación/sealed.
- No ejecutar código del candidato en proceso privilegiado; aislamiento requerido según 17.

## 4. Dependencias
- Requiere 03, 07, 14, 17 y perfil 18; usa prompts/skills 19 y tools 20 cuando corresponda.
- 25–28 fijan guards en evaluator y perfiles de candidato.
- La API de eventos debe confirmarse con responsables de paquete durante implementación.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: listeners Cordis (`ctx.on`) y eventos de agent/tools; guards upstream tienen ownership por paquete.
- Propuesto: `GuardManifest` con eventos, prioridad dentro de rango userland, estado, límites y resultados permitidos.
- Al cargar perfil, validar nombres de eventos contra allowlist de 14 y ordenar guards determinísticamente.
- Kernel conserva prioridad final; un guard userland solo recomienda o detiene su propio flujo bajo policy.

## 6. Flujo y estados
- Validar manifest y tests al preparar perfil; rechazar listener a evento no autorizado.
- Durante tarea, invocar guards en orden fijado y medir su tiempo/recursos por evento.
- Resultado se normaliza como `continue`, `stop-with-reason` o `recover-within-budget`; no permite elevar permisos.
- Error/timeout de guard crítico cancela tarea; guard opcional fallido se reporta según policy fija, nunca se salta silenciosamente.

## 7. Seguridad y recursos
- Limitar duración, memoria, recurrencia y número de callbacks; detectar reentrada y ciclos.
- Middleware no puede reemplazar executor ni leer sealed; estado por tarea, sin singleton global.
- Controlar `next()` conforme a semántica Cordis; guard no debe cortar cadena de seguridad.
- Nunca permitir que una configuración propuesta suprima listeners kernel requeridos.

## 8. Persistencia y compatibilidad
- Versionar código/configuración y referencias por digest en HarnessProfile 18.
- Tarea registra orden efectivo, digest y resultados permitidos, no contenido sealed.
- Cambios de eventos requieren nueva versión de manifest; configuración antigua inválida bloquea activación.
- No reescribir guard activo en sitio; crear nueva revisión para conservar reproducibilidad.

## 9. Fallos, cancelación y recuperación
- Abortar señal y esperar terminación cooperativa al cancelar; exceder plazo deja tarea fallida y recursos contenidos.
- Si el listener falla antes de `next()`, normalizar la decisión de acuerdo a policy fija y registrar error.
- Reinicio no reanuda estado interno arbitrario; inicia nueva tarea desde checkpoint declarado o falla cerrada.
- Guard que intenta manipular policy o sealed se rechaza y marca violación de manifiesto.

## 10. Aceptación positiva y negativa
- Positiva: guard acotado en evento autorizado detecta condición y produce decisión determinista bajo fixture.
- Negativa: guard que omite listener kernel, duplica llamadas o excede presupuesto no se activa.
- Negativa: listener no autorizado, efectos no declarados, reentrada o acceso a sealed se bloquean.
- Negativa: guard no puede convertir falla de evaluación en éxito ni alterar marks.

## 11. Verificación y rollback
- Probar composición Cordis real, orden, `next()` único, reentrada, timeout, cancelación y disposición.
- Verificar en operación efectiva que los guards kernel permanecen presentes ante overlays del candidato.
- Rollback apunta a digest anterior del perfil; al no existir avance durable se mantiene borrador.
- No se ejecutaron tests ni se declara guard de usuario implementado.
