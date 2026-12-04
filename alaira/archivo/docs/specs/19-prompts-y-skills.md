# 19 — Prompts y skills versionados

Estado: borrador de preparación; la composición existe, pero faltan revisiones durables por perfil.

## 1. Objetivo
- Administrar prompts y skills de userland como artefactos versionados en Git y referenciados por perfil.
- Mantener hash, procedencia y compatibilidad con las secciones del kernel de 14.
- Hacer toda propuesta sujeta al manifiesto 17 y a activación manual de 18.

## 2. Estado actual con fuentes y símbolos
- `packages/core/system-prompt/src/index.ts` expone secciones/contexto; `packages/core/agent/src/index.ts` declara la API del Agent, incluida inyección; `packages/context/agent-instructions/src/index.ts` aporta instrucciones de workspace.
- `skill/tool-skill` carga catálogo y calcula SHA-256 de entries mediante `digestCatalogEntries` (`packages/skill/tool-skill/src/index.ts`).
- `packages/preset/agent-preset-registry/src/index.ts` conserva generaciones montadas para Agents vivos; esa retención no es almacenamiento de revisiones de prompts/skills por perfil.
- No hay versionado Git de prompts de usuario por perfil ni contrato duradero conjunto.

## 3. Alcance y exclusiones
- Definir estructura legible de prompt/skill, frontmatter validado, revision, digest y referencia al perfil 18.
- Permitir texto y metadata de userland; no permitir cambios a evaluator, policy, executor o prompts de seguridad del kernel.
- Skills declaran tools requeridas, permisos, entradas/salidas, límites y pruebas; una skill no puede autoautorizar tools.
- Fuera: edición directa de sesiones, credenciales, archivos fuera de 17 o traducción automática como gate.

## 4. Dependencias
- Requiere 14 (secciones/contexto), 17 (allowlist) y 18 (perfil/identidad).
- 20 y 21 detallan tools y guards referenciados.
- 27/28 usan snapshots versionados; dependencias de task-suite 22 siguen abiertas.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: `systemPrompt.assemble`, skills cargadas por `tool-skill`, digest de catálogo y presets.
- Propuesto: `PromptRevision` y `SkillRevision` inmutables con `path`, `revision`, `contentDigest`, `requires`, `limits`.
- Perfil contiene referencias por digest; runtime resuelvelas y verifica contenido antes de ensamblar prompt.
- No cambiar API de `systemPrompt` ni interpretación de skills existentes sin migración compatible.

## 6. Flujo y estados
- Cambio inicia como diff Git en candidato permitido; parser valida metadata y referencias.
- Verificador compila prompt/skill y resuelve dependencias contra el perfil target.
- Al aceptar una revisión humana, el commit/digest queda inmutable; tarea registra digest efectivo.
- States: `draft`, `validated`, `referenced`, `active`; solo activación manual mueve puntero.
- Referencia ausente o digest divergente falla antes de que texto llegue al modelo.

## 7. Seguridad y recursos
- Prompt/skill se considera entrada no confiable aunque esté versionada; no puede otorgar autoridad técnica.
- Limitar longitud, profundidad de referencias, número de skills y tokens ensamblados con presupuestos fijos.
- Escapar/renderizar metadatos como datos; prohibir interpolación de secretos o contenido del split sealed.
- Aplicar controles de rutas y side effects de 17, incluidos symlinks y procesos externos.

## 8. Persistencia y compatibilidad
- Guardar revisiones en Git; resolver por commit/hash y mantener historia, sin mutar revisiones referenciadas.
- Perfil guarda digest de cada prompt y skill y la versión del parser.
- Migraciones crean nuevas revisiones; fallback a “última versión” no es válido para tarea reproducible.
- Datos model-visible se reflejan en el registro de tarea conforme a la política de sesión; nunca guardar sealed.

## 9. Fallos, cancelación y recuperación
- Error de parsing, dependencia o hash detiene resolución antes de ejecutar modelo.
- Cancelar valida/libera temporales, sin activar revisiones parciales.
- Si reinicio ocurre tras activar, recuperar desde commit/digest completo; estado ambiguo se marca inactivo.
- Un prompt/skill que falla durante tarea produce fallo registrable; no se reemplaza con versión distinta automáticamente.

## 10. Aceptación positiva y negativa
- Positiva: prompt y skill válidos se resuelven a hashes exactos y se reproducen desde perfil fijado.
- Negativa: archivo fuera de manifiesto, metadata inválida, dependencia faltante o contenido alterado se rechaza.
- Negativa: texto que solicite permiso no modifica permisos; skill no obtiene tools no declaradas y aprobadas.
- Negativa: perfil no carga revisión distinta por ausencia de la requerida.

## 11. Verificación y rollback
- Verificar parseo, límites, referencias, hash, reconstrucción tras reinicio y rechazo fuera de allowlist.
- Probar prompt ensamblado en una composición Cordis real y comprobar registro de digest usado.
- Reversión apunta manualmente a commit/revisión anterior; jamás reescribe historial ni borra evidencia.
- Gates de documentación y formato se determinan al implementar; aún no ejecutados.
