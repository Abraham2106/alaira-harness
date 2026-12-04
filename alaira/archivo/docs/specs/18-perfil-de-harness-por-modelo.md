# 18 — Perfil de harness por identidad de modelo

Estado: borrador de preparación. Los perfiles existentes configuran motores; este perfil de harness no existe.

## 1. Objetivo
- Fijar prompts, skills, guards y parámetros de contexto por identidad concreta de modelo.
- Mantener el perfil como overlay Cordis revisable, hasheado, activado y revertido manualmente.
- Evitar confundirlo con perfiles de motor que configuran carga, inferencia o ejecución.

## 2. Estado actual con fuentes y símbolos
- Existen `ModelProfile` en `packages/host/local-models/src/model-factory.ts`, `ModelDefinition` en `model-definitions.ts` y `ExecutionProfile` en `execution-profiles.ts`; son perfiles de motor/modelo local.
- `docs/specs/00-estado-actual.md`, §2: ninguno fija prompts, guards o skills por identidad de modelo.
- Cordis compone bundles y patches de perfil/home; `packages/bundle/web-app/README.md` documenta persistencia de configuración en `$DSH_HOME/profiles/web/cordis.patch.yml`.
- `packages/core/system-prompt/src/index.ts` expone secciones/contexto; `packages/skill/tool-skill/src/index.ts` calcula digest de catálogo con `digestCatalogEntries`.
- El registry retiene generaciones montadas para Agents vivos; el código consultado no ofrece selector de harness por identidad de modelo ni revisiones durables de este overlay.

## 3. Alcance y exclusiones
- Proponer un overlay con referencias versionadas a superficies autorizadas por 17 y valores admitidos por 14.
- Identidad incluye provider/model id y revisión/hash de artefacto cuando exista; no inferir identidad solo del nombre visible.
- Activación y reversión son acciones manuales del manager/usuario; no hay activación automática por mejora de métrica.
- Excluir cambios en policy, motor, pesos, secretos, evaluator, splits, ledger y código del kernel.

## 4. Dependencias
- Requiere contratos 05, 06 y 12 para identidad disponible; 17 para allowlist; 14 para parámetros expuestos.
- 19, 20 y 21 definen los elementos versionados del perfil.
- 25–28 consumen perfiles congelados; requieren manifiesto y revisión estables.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: perfiles de motor y overlays Cordis; su semántica no debe cambiar.
- Propuesto: `HarnessProfile` inmutable `{modelIdentity, revision, entries, manifestDigest, contentDigest}`.
- `resolveHarnessProfile(identity, revision)` exige coincidencia exacta y devuelve configuración validada antes de iniciar tarea.
- `activate(profileDigest)` y `revert(previousDigest)` son operaciones explícitas con registro; no se exponen al modelo.

## 6. Flujo y estados
- El manager prepara perfil a partir de entries permitidas y conserva fuente/revisión de cada una.
- Canonicalizar serialización, ordenar entries y calcular digest sobre bytes normalizados.
- La tarea registra identidad exacta, digest y valores efectivos antes de la primera llamada al modelo.
- Activación cambia un puntero de perfil mediante acción humana confirmada; rollback restaura el digest anterior.
- Perfil desconocido, identidad ambigua o hash distinto bloquea la tarea en `profile-mismatch`.

## 7. Seguridad y recursos
- Resolver las rutas de entries bajo la allowlist 17 y rechazar symlink/reparse escapes.
- No permitir que prompts o skills cambien la policy que controla tools, filesystem o evaluación.
- Aplicar límites de tokens, cantidad de entries y tamaño total antes de montar el overlay.
- Separar datos de identidad del modelo de credenciales del proveedor; no incluir tokens en el perfil ni en el hash visible.

## 8. Persistencia y compatibilidad
- Guardar revisiones inmutables junto con overlays Cordis y conservar el digest de contenido.
- El puntero activo es metadata aparte; no sobrescribir una revisión previa al guardar.
- Compatibilidad solo por migración explícita y nueva revisión; una revisión no migrada no se activa.
- Export/import conserva el digest verificable; perfiles de motor se mantienen intactos.

## 9. Fallos, cancelación y recuperación
- Hash inválido, entry prohibida o versión no disponible impide activación y mantiene el puntero previo.
- Fallo durante escritura temporal descarta temporal y conserva revisión activa.
- Si el proceso cae al cambiar puntero, al reinicio se valida journal/metadata y se selecciona la última revisión confirmada.
- Cancelar una tarea no activa ni revierte perfiles; solo detiene esa ejecución y conserva linaje.

## 10. Aceptación positiva y negativa
- Positiva: una composición Cordis real en home aislado carga el perfil cuyo digest coincide con el activo y registra ese digest en cada request/tarea.
- Positiva: activar, reiniciar, revertir y reiniciar después de una caída recupera la revisión confirmada y sus valores efectivos; conserva ambas revisiones.
- Negativa: nombre parecido, provider distinto, digest alterado o revisión ausente no resuelven silenciosamente.
- Negativa: perfil no puede ampliar allowlist ni cambiar policy, reglas de evaluación o superficies protegidas.

## 11. Verificación y rollback
- Probar identidad exacta, ambigüedad, digest/valores en el request, canonización y persistencia mediante composición Cordis real con home aislado.
- Probar ciclo activate → restart → revert → restart y caída en cada punto de persistencia; hash del storage sin perfil efectivo en el request no satisface el gate.
- Asegurar que los perfiles de motor siguen teniendo la semántica previa y no se interpretan como harness profiles.
- Verificar rechazo técnico de referencias fuera de 17; revisión humana sola no es suficiente.
- Rollback manual restaura digest previo; antes de G3 no se declara persistencia validada.
