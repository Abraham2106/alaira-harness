# 17 — Userland: superficies editables y prohibidas

Estado: borrador de preparación. No implementado. La autoridad de escritura requiere enforcement en el executor.

## 1. Objetivo
- Declarar qué archivos del harness puede proponer cambiar un candidato y qué queda protegido.
- Convertir la lista en política ejecutable compartida por proponente, validador y promoción.
- Rechazar intentos fuera de manifiesto; un patch no puede ampliar su propia autoridad.

## 2. Estado actual con fuentes y símbolos
- Cordis carga composición mediante bundles, perfil, patch del home y overlays `--patch` (`docs/specs/00-estado-actual.md`, §1).
- `packages/settings/settings/src/index.ts` compone settings; `packages/core/tools/src/index.ts` expone `ctx.tools` y su pipeline de ejecución.
- `packages/interaction/permission-presets/src/index.ts` y `packages/fs/fs-sandbox/src/index.ts` aplican permisos/sandbox de workspace, no un manifiesto de rutas para candidatos.
- No existe un registro de superficies editables o prohibidas para autoedición (diagnóstico §2, Self-improving).
- Símbolos/rutas anteriores son evidencia de seams existentes; la función propuesta sigue pendiente.

## 3. Alcance y exclusiones
- Definir un manifiesto fijado por autoridad confiable mediante revisión y hash: rutas raíz permitidas, patrones de archivos, operaciones admitidas y límites de tamaño. No se requiere firma criptográfica adicional.
- Denegar por defecto secretos, credenciales, sesiones, pesos/modelos, logs privados, homes, `.git`, herramientas de policy y datos de evaluación.
- Excluir cambios al kernel, executor, sandbox, manifiesto, evaluator, splits, ledger, regla de promoción, rollback y configuración del flag.
- No resolver permisos generales ni permitir que instrucciones del modelo creen excepciones.

## 4. Dependencias
- Requiere 03 (interfaces), 07 (policy), 14 (contexto) y decisión explícita sobre superficies de userland.
- 18–21 consumen la allowlist; 25–28 la aplican en evaluación, propuestas y promoción.
- La implementación depende de G2 y de worktrees aislados; el HEAD `2b6f6945ab` es un snapshot parcial y el cierre durable/rollback de D1 sigue pendiente.

## 5. Modelo e interfaces propuestos vs existentes
- Existente: permisos de sandbox por sesión y composición de Cordis; no son control de escritura por candidato.
- Propuesto: `SurfaceManifest` inmutable `{revision, digest, allow, deny, limits}` y `CandidateChange` con ruta normalizada, operación y hash.
- `authorizeChange(manifest, change, filesystem)` valida el destino real y devuelve decisión estructurada; toda escritura pasa por este executor.
- El proponente recibe capacidades acotadas al worktree y no el manifiesto mutable ni credenciales del executor.

## 6. Flujo y estados
- El manager fija manifiesto y digest antes de crear candidato; se copia como solo lectura a la evaluación.
- Cada archivo se resuelve bajo una raíz canónica; se rechazan traversal, rutas absolutas ajenas, ADS y enlaces fuera de raíz.
- El executor verifica symlinks/reparse points y vuelve a comprobar identidad del destino en el punto de escritura para evitar TOCTOU.
- La autorización se evalúa para cada creación, modificación, borrado o rename; patch que cambia policy se rechaza completo.
- Estados: `authorized`, `rejected`, `stale-manifest`; cualquier error de resolución falla cerrado.

## 7. Seguridad y recursos
- Normalizar separadores, casing según volumen, Unicode y rutas DOS antes de comparar; canonicalizar la raíz una vez.
- Comparar ruta canónica y destino abierto; no confiar en prefijos de string ni en rutas declaradas por Git únicamente.
- Rechazar links, junctions y reparse points que escapen, así como subprocesos o tools con efectos fuera del worktree.
- Limitar bytes, archivos, profundidad, operaciones y tiempo por candidato; límites fijos por política versionada.
- Rechazo se registra sin contenido secreto; no inspeccionar ni copiar credenciales a evidencia.

## 8. Persistencia y compatibilidad
- Persistir manifiesto versionado con revisión y hash criptográfico; cambiarlo requiere nueva revisión manager y nueva evaluación.
- Registrar hash del manifiesto en cada candidato y resultado, sin guardar contenido de rutas prohibidas.
- Una revisión ausente, ilegible o incompatible invalida el candidato; no se aplica compatibilidad permisiva.
- Ninguna superficie previamente denegada se habilita implícitamente por un cambio de formato.

## 9. Fallos, cancelación y recuperación
- Error de permisos, carrera o filesystem cancela la escritura y marca el candidato rechazado.
- Si ocurre después de una escritura parcial, se descarta el worktree completo; no se intenta restaurar rutas globales.
- Cancelación termina procesos hijos y libera handles antes de marcar `cancelled`; timeout deja worktree en cuarentena hasta limpieza segura.
- Una caída antes de registrar resultado se recupera como ronda incompleta, nunca como candidato aprobado.

## 10. Aceptación positiva y negativa
- Positiva: cambio a archivo permitido dentro del worktree pasa con manifiesto y digest fijados.
- Negativa: rutas fuera de allowlist, traversal, symlink/junction escapando o carrera de reemplazo se rechazan en el executor.
- Negativa: patch que toca manifiesto, policy, evaluator, split, ledger o regla de promoción no puede autorizarse a sí mismo.
- Negativa: herramienta/subproceso que intenta escribir fuera del worktree se contiene o hace fallar la ronda.

## 11. Verificación y rollback
- Agregar pruebas positivas y negativas por operación, separadores, casing, junctions, TOCTOU y escritura directa/alternativa.
- Probar que todas las rutas de escritura pasan por el mismo executor; una fachada de UI no cuenta como enforcement.
- Verificar digest persistido y rechazo con manifiesto alterado; ejecutar en filesystem y plataforma objetivo antes de G3.
- Rollback consiste en descartar candidato y volver al puntero durable aprobado; la garantía aún depende del snapshot D1.
