# WP2.7 fase A — Catálogo de tareas y verifiers deterministas (L11)

Fecha: 3 de noviembre de 2026.
Rama: `lane/L11-task-suite-a`.
Worktree: `C:\ah\wt\L11-task-suite-a`.
HEAD base: `a9eacced22b6bfe939706082fef27d0ea4632f83`.
Commit fase A: `50b3c723beae4a5b86acb1d1f36acd88e652c6f3`.
Commit de integración: `89fa80660b41976ed031aa65d66f4b0e13d8a288`.
Estado: fase A implementada, integrada y probada; fase B (runs durables, baseline, aislamiento OS) no iniciada.

## 1. Alcance ejecutado

Se implementó la fase A de WP2.7 descrita en `docs/specs/22-task-suite-y-verifiers.md §4, §6, §11`:

- catálogo versionado de tareas con identidad `id@version` inmutable;
- verifiers deterministas de solo lectura sobre artefactos explícitos;
- estados `pass | fail | error | unsupported`;
- controles negativos de manifiesto, rutas, límites y capacidades;
- evidencia marcada como sintética, nunca como baseline.

No se ejecutaron candidatos, comandos, Git ni procesos propuestos por modelos. El paquete no lee ni escribe workspaces, no resuelve symlinks y no aplica permisos de sistema operativo.

## 2. Qué se implementó

### 2.1 Paquete

| Elemento | Valor |
| --- | --- |
| Ruta | `packages/alaira/task-suite` |
| Nombre | `@deepseek-ai/dsh-alaira-task-suite` |
| Entrada | `src/index.ts` |
| Salida | `lib/types/**` (compilación TS) y `lib/index.js` (bundle raíz) |
| Dependencias de ejecución | solo builtins de Node (`node:buffer`, `node:crypto`, `node:fs`, `node:path`) |

El manifiesto declara `@deepseek-ai/cordis` como peer/dev por convención del workspace, igual que `@deepseek-ai/dsh-util-values`; ningún módulo la importa. Las pruebas usan `vitest` y la comprobación de tipos usa `typescript`, ambos provistos por la raíz.

### 2.2 API pública

- `loadTaskCatalog(dir)`: lee `*.task.json`, ordena por `id` y `version`, rechaza duplicados y cataloga vacío.
- `TaskCatalog.from/list/get/hash`: identidad exacta y hash determinista del catálogo.
- `parseTaskManifest(raw, source)`: validación estricta, límites que solo pueden endurecerse, métrica opcional (`null` = sin métrica).
- `evaluateTask(definition, artifact)`: normaliza el artefacto, aplica el verifier y devuelve un resultado congelado.
- `normalizeTaskPath`: higiene de claves de fixture (barras, rutas absolutas, unidades Windows, segmentos vacíos, `.`/`..`, NUL).
- Verifiers: `exact-text`, `json-subset`, `text-checks`, `file-set`, `git-snapshot`.

### 2.3 Estados y evidencia

- Entrada inválida, límite excedido o error de observación del verifier: `error`.
- Capacidad, modalidad o tipo de verifier no implementado: `unsupported`.
- `metricValue`: `1` en `pass`, `0` en `fail`, `null` en `error` y `unsupported`.
- Todo resultado lleva `evidenceKind: "synthetic"` y `baseline: false`.
- El detalle de fallo solo expone hashes y rutas/índices, no vuelca contenido candidato.

### 2.4 Catálogo de ejemplo

Cinco tareas en `tasks/`, una por verifier:

- `text-greeting` (`exact-text`, normalización `trim+crlf`);
- `json-status` (`json-subset`, campos extra permitidos);
- `text-checks` (requeridos/prohibidos y techo de líneas);
- `files-greeting` (`file-set`, sin archivos extra);
- `git-snapshot` (status y diff capturados, Git nunca ejecutado).

### 2.5 Documentación

`README.md`, `README.zh.md` y `README.i18n.yaml` documentan formato, verifiers, estados, límites y trabajo diferido. La pareja bilingüe fue registrada y validada.

## 3. Archivos entregados

Todos dentro del commit `50b3c723be`.

| Archivo | Propósito |
| --- | --- |
| `package.json`, `tsconfig.json` | manifiesto y proyecto TS |
| `src/types.ts` | vocabulario de manifiesto, artefacto y resultado |
| `src/error.ts` | códigos estables de error |
| `src/canonical.ts` | JSON canónico y hash |
| `src/path.ts` | higiene de rutas |
| `src/manifest.ts` | parser estricto y límites |
| `src/catalog.ts` | catálogo inmutable y orden determinista |
| `src/artifact.ts` | normalización, tamaños y hash de artefacto |
| `src/verifiers.ts` | cinco verifiers deterministas |
| `src/runner.ts` | estados, detalle sanitizado y resultado sintético |
| `src/index.ts` | superficie pública |
| `tasks/*.task.json` | catálogo de ejemplo (5 tareas) |
| `tests/task-suite.spec.ts` | 31 pruebas de aceptación y negativas |
| `tests/fixtures/**` | manifiesto inválido, traversal, verifier desconocido, capacidad ausente, modalidad desconocida, duplicados, mismatch y catálogo vacío |
| `README.md`, `README.zh.md`, `README.i18n.yaml` | documentación bilingüe |

## 4. Comandos ejecutados y resultados

Ejecutados desde `C:\ah\wt\L11-task-suite-a` salvo el informe:

| Comando | Resultado |
| --- | --- |
| `node node_modules/vitest/vitest.mjs run packages/alaira/task-suite/tests/task-suite.spec.ts` | 1 archivo, **31/31 pruebas pasan** |
| `node node_modules/typescript/bin/tsc -b packages/alaira/task-suite/tsconfig.json` | sin errores |
| `node --max-old-space-size=6144 node_modules/typescript/bin/tsc -b tsconfig.host.json` | **sin errores (EXIT=0)**; el mismo comando con el heap por defecto (4 GB) agotó memoria en este entorno |
| `node node_modules/tsdown/dist/run.mjs --config-loader native --env.DSH_BUILD_FACE host --filter @deepseek-ai/dsh-alaira-task-suite` | **`packages/alaira/task-suite/lib/index.js`, 31.43 kB, EXIT=0** |
| `node --import tsx scripts/verify-translation-pairing.ts packages/alaira/task-suite/README.md` | pareja consistente |
| hook `lefthook` pre-commit | translation pairing, lint, whitespace y vendor manifest: OK |
| `node --import tsx scripts/verify-package-readme-limitations.ts` | falla solo en 7 paquetes preexistentes (`api-drivers`, `audit`, `kernel-contracts`, `remote-control`, `tool-policy`, `local-models`, `driver-fake`); **no incluye `task-suite`** |

Nota: `pnpm exec` en el worktree dispara instalación y reescribe `pnpm-lock.yaml`; un intento accidental durante la fase A se revirtió. La integración posterior edita el lockfile de forma intencional y acotada (solo el importer del paquete), como muestra el diff del commit `89fa80660b`.

## 5. Controles negativos cubiertos

- Manifiesto malformado, identidad/versión inválida, métrica inválida y assertions vacías.
- Rutas con `..`, absolutas, unidades Windows, separadores duplicados, `./` y NUL.
- Claves de fixture que colisionan tras normalizar separadores.
- Verifier desconocido, modalidad desconocida y capacidad ausente → `unsupported`.
- Catálogo vacío, duplicados `id@version` y modalidad/verifier incompatibles.
- Artefacto ausente o del tipo equivocado, contenido no textual, JSON inválido.
- Límites de archivos, bytes por archivo y bytes totales.
- Texto candidato con apariencia de comando del host: se verifica que no se ejecuta y que el archivo marcador permanece intacto.
- Resultados congelados, deterministas, sin baseline y con `metricValue` correcto.

## 6. Dependencias reales

- **Código de producción:** Node 22+ (`node:fs`, `node:path`, `node:crypto`, `node:buffer`). Sin red, sin DB, sin motor, sin UI.
- **Pruebas:** `vitest` de la raíz.
- **Tipos:** `typescript` de la raíz.
- **Integración:** aplicada en `tsconfig.host.json` y `pnpm-lock.yaml` mediante el commit `89fa80660b`.

No se agregaron dependencias de modelo, GPU, credenciales ni servicios externos.

## 7. Integración aplicada

Commit `89fa80660b41976ed031aa65d66f4b0e13d8a288`: 2 archivos, 7 inserciones.

1. `tsconfig.host.json`, dentro de `references`:

```json
{ "path": "./packages/alaira/task-suite" }
```

2. `pnpm-lock.yaml`, bajo `importers`:

```yaml
  packages/alaira/task-suite:
    devDependencies:
      '@deepseek-ai/cordis':
        specifier: workspace:~
        version: link:../../../vendor/cordis
```

3. Build: no requirió configuración local. El `tsdown.config.ts` raíz descubre `packages/*/*` y usa `lib/types/{index,startup}.js` como entrada; el bundle filtrado generó `packages/alaira/task-suite/lib/index.js` (31.43 kB) sin un `tsdown.config.ts` propio.

4. Pruebas: la inclusión de `packages/*/*/tests/**/*.ts` en `tsconfig.host.json` cubre el nuevo paquete; no hizo falta un perfil ni un script de test nuevo.

Verificación de la integración:

- `tsc -b tsconfig.host.json` con `--max-old-space-size=6144`: **EXIT=0**.
- `tsdown --filter @deepseek-ai/dsh-alaira-task-suite`: **EXIT=0**, `lib/index.js` generado.
- Carga del bundle compilado: **5 tareas**, hash `ae06e09d40ddf6b733526ae7089e9fbe6d200d0d26ee2781eb532b4ead9246e4`.
- `vitest`: **31/31**.
- `git status` limpio tras el commit; solo cambiaron los dos archivos previstos.

## 8. Límites y afirmaciones que no se hacen

- **No hay baseline.** Los resultados son evidencia sintética de conformidad; `baseline: false` es explícito.
- **No hay confinamiento OS.** La higiene de rutas es validación de datos; una carpeta temporal o una allowlist no demuestran aislamiento de escritura, lectura, red, procesos, reparse points ni hardlinks.
- **No hay ejecución de candidatos.** El runner recibe un objeto de artefacto ya producido; no lanza modelos, shells, Git ni programas.
- **No hay sandbox.** `packages/sandbox/sandbox-windows-acl` no se usó ni se presenta como garantía.
- **No hay runs durables, cancelación, cuarentena ni GPU ownership.** Pertenecen a la fase dependiente de WP2.3/spec 13.
- **Verifiers deliberadamente pequeños.** Sin regex, parches, binarios, renombres ni detección de symlinks.
- **`metricValue` no es una métrica de calidad.** Solo refleja el estado del verifier para esa tarea y versión.
- **El catálogo de ejemplo no se publica.** Vive en `tasks/` del repositorio; `files` solo declara `lib`, así que el tarball npm no lo incluye.

## 9. Inspección WP2.4 — mecanismo de contexto

Alcance: inspección de puntos de extensión y propuesta acotada, sin cambios de código.

### 9.1 Seams verificados

- `packages/core/system-prompt/src/index.ts`: `section`, `context`, `variable`, `assemble` y `suppressRuntimeContext`. Las secciones se ordenan por `order` y nombre; un `complete` registrado se restaura tras el waterfall.
- `packages/core/agent/src/runtime-types.ts` y `packages/core/agent-loop/src/agent.ts`: `AgentHandle.inject` inserta un `UserMessage` en el inbox sin despertar el driver.
- `packages/core/agent-loop/src/agent.ts`: ensambla el prompt por paso y proyecta el contexto de runtime (`RuntimeContextProjection`).
- `packages/compaction/compaction/src/index.ts`: servicio `ctx.compaction`; `compaction-basic` implementa la política.
- `packages/spill/spill/src/index.ts`: servicio `ctx.spillStore`; `spill-local` implementa almacenamiento privado y `spill-policy` decide cuándo derivar contenido.

### 9.2 Contraste spec 14 / dependencias / consumidores

- `docs/specs/14-mecanismo-de-contexto.md` declara depender de G0, pero `docs/specs/00-indice.md` fija 03 como dependencia y L9 parte de G1. La dependencia debe corregirse o justificarse.
- 17 y 19 son consumidores posteriores del contrato de contexto, no prerequisitos de la fase de inspección.
- `compaction-basic` está desactivado en el perfil web (`packages/bundle/web-app/cordis.patch.yml`).
- Los límites reales de contexto provienen de `llm.resolveModelInfo().context.contextWindow`; si falta, `compaction-basic` falla con `TargetPressureConfigError`, no inventa una ventana.
- `spill-policy` es opt-in y usa `maxInlineTokens`; `spill-local` usa un root privado y `cleanupPeriodDays`.

### 9.3 Propuesta acotada

1. Corregir en spec 14 la dependencia declarada (G0/G1 y spec 03) y separar el contrato mínimo de las superficies de 17/19.
2. Documentar una tabla de propietario, precedencia y hash por sección/contexto antes de implementar perfiles.
3. No implementar todavía: no hay código de contexto nuevo, ni perfil, ni activación.

## 10. Pendiente y siguiente paso

Pendiente:

- ejecutar la suite completa del repositorio y el pipeline CI con la integración ya aplicada (el typecheck agregado del host y las pruebas del paquete ya pasan);
- fase B: runs durables, baseline real, aislamiento OS y controles adversariales de red/procesos/reparse, dependientes de WP2.3/spec 13;
- decidir si el catálogo de ejemplo se amplía con más tareas o se mantiene como fixture de aceptación.

Siguiente paso recomendado: revisar los commits `50b3c723be` (fase A) y `89fa80660b` (integración), ejecutar CI y, cuando WP2.3/spec 13 cierre sus contratos, abrir la fase B sin reutilizar este trabajo como baseline.

## 11. Estado del repositorio

- Rama `lane/L11-task-suite-a`, HEAD `89fa80660b41976ed031aa65d66f4b0e13d8a288`.
- Dos commits: `50b3c723be` (fase A, 30 archivos del paquete) y `89fa80660b` (integración, 2 archivos, 7 inserciones).
- Sin merge, sin push y sin publicación.
- Los cambios compartidos se limitan a `tsconfig.host.json` y al importer del paquete en `pnpm-lock.yaml`; no se tocó `core`, motores, UI, políticas, auditoría ni credenciales.
- `git status` limpio tras el commit de integración.
