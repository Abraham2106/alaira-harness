# 00 — Estado actual (diagnóstico de Fase 0)

## Nota de vigencia — 6 de noviembre de 2026

Este documento conserva el diagnóstico histórico de Fase 0 del 3 de noviembre. Sus afirmaciones de ausencia de commits, contratos o auditoría no describen la revisión actual. El estado vigente está en [TASK-PLAN](../../planificacion/TASK-PLAN.md), [GOAL-VIGENTE](../../planificacion/GOAL-VIGENTE.md) y sus evidencias fechadas. La revisión CLI del 6 de noviembre separa paquete, protocolo y ejecutable y no certifica aislamiento nativo. No interpretar esta nota como cierre de puertas pendientes.


Fecha: 3 de noviembre de 2026. Alcance: inspección de solo lectura del repositorio `deepseek-harness/` y de la carpeta del proyecto. No se ejecutaron builds ni tests. Lo que no se pudo comprobar se marca **NO VERIFICADO**.

Ubicación de estas specs: `docs/specs/` en la carpeta del proyecto, no dentro de `deepseek-harness/`. Motivos: (1) `deepseek-harness` es la raíz del repositorio público y su `AGENTS.md` impone gates de documentación (bilingüe, presupuestos de palabras, `doc-sync`) que estas specs no siguen; (2) hay una compilación integrada en curso por otro agente (checkpoint 19) y no se debe tocar ese árbol. Las specs pueden moverse más tarde si se decide publicarlas.

## Contraste con la descripción del usuario

| Afirmación | Resultado |
|---|---|
| Fork del harness open source de DeepSeek | Confirmado. `deepseek-harness/UPSTREAM.md`; remoto `upstream` = `github.com/deepseek-ai/deepseek-harness`, push deshabilitado |
| Carga modelos locales (llama.cpp, QVAC) | Confirmado, y además Ollama y LM Studio opcional (`packages/host/local-models/src/engines.ts`, `lmstudio-engine.ts`) |
| Sin telemetría | Confirmado **solo por configuración del home**, no por defecto del producto (ver deuda D4) |
| Sin cuenta de DeepSeek | Confirmado para modelos locales; los paquetes `credentials/deepseek-account*` siguen en el árbol |
| Marketplace que busca, descarga y configura | Confirmado (`library.ts`, `catalog.ts`, `LocalMarketplacePanel.tsx`) |

No hay contradicción que bloquee. Hay un hallazgo crítico que no contradice la descripción pero condiciona todo el plan: **el fork no tiene ningún commit propio** (D1).

## 1. Lenguaje, estructura, build y ejecución

- **Lenguaje:** TypeScript ESM estricto en `packages/*/*` (Host Node y Client React). SDK Python en `python/`. Addon nativo en `native/` (lenguaje NO VERIFICADO). Lanzador e instalador Windows: PowerShell, C# y NSIS (`installer-build/`, `scripts/packaging/windows/`, según `LEEME.md` y `RELEVO-AGENTES.md`).
- **Framework:** Cordis vendorizado (`vendor/`). Todo es plugin, incluido el agent-loop (`docs/architecture.md`).
- **Estructura:** `packages/<grupo>/<paquete>/` publicados como `@deepseek-ai/dsh-<paquete>`; `apps/` (cli, web, desktop, local-installer-runtime); `docs/`; `scripts/` (gates); `benchmarks/`; `snapshots/`.
- **Composición:** perfiles (`web`, `headless`, `sdk`, `sdk-minimal`, `acp`) → bundles (`packages/bundle/*/cordis.patch.yml`) → `cordis.patch.yml` del perfil → patch del home → overlays `--patch`. `dsh --profile web --dump-config` imprime el árbol efectivo.
- **Toolchain local:** Node `24.22.1` portable y pnpm `11.28.5` en `.runtime/` (`LEEME.md`).
- **Build:** `pnpm run build:artifacts` (tsc + tsdown + Vite) y `pnpm run build:check`; `pnpm run build` hace ambos (`deepseek-harness/AGENTS.md`).
- **Tests:** `pnpm run test` (Vitest), `test:coverage` (gate CI 100% por archivo), `test:snapshot` (replay sin clave), `test:e2e` (API real), `test:expected`.
- **Ejecución:** `Iniciar Harness.ps1` fija `DSH_HOME=.dsh-home`, `DSH_PERMISSION_MODE=danger-full-access`, `DSH_TELEMETRY_MODE=DISABLED`, elimina variables con nombres de secretos y lanza `apps/cli/lib/bin.js web --host 127.0.0.1 --port 3080`. Modo desarrollo: `pnpm run dev:web` en 3081 con `.dsh-home-dev`.

## 2. Estado por componente del diagrama

Leyenda: EXISTE (implementado con evidencia de código), PARCIAL (piezas presentes, falta parte del contrato del diagrama), FALTA, NO VERIFICADO.

### Clientes

| Componente | Estado | Evidencia |
|---|---|---|
| UI local | EXISTE | `packages/client/*` (~60 paquetes UI); modelos locales en `packages/client/ui-settings-models/src/` (`LocalModelsSection`, `LocalEnginePanel`, `LocalLibraryPanel`, `LocalMarketplacePanel`, `LocalConfigurationPanel`, `LocalProfilesPanel`, `LocalModelImport`, `local-chat-controller.ts`) |
| Remote control (Tailscale) | PARCIAL | Existe la base: `packages/api/gateway` (RPC/streams Typert), `api/remote-access` (`RemoteAccessService`: RBAC de peers no owner, `decide`, `allows`), `client/connection` (token de proceso → cookie). `host/webserver` acepta un literal IP concreto, rechaza comodines y admite `tls` (README). **Tailscale: FALTA** (sin coincidencias en `packages/` ni `propuestas/`). Diseño previo en `propuestas/investigacion-remote-control-produccion-2026-11-02.md` §16 |

### Kernel

| Componente | Estado | Evidencia |
|---|---|---|
| Scheduler / runs durables | PARCIAL | Sesiones durables y reanudables: `core/agent` (`AgentRegistry.resume`), `core/agent-loop`, `session/session-persistence-jsonl` (formato lógico v4, `session-format-catalog/src/generated.ts`). Durables también `schedule` y `goal`. `jobs-local` y `workflow` son de proceso: no sobreviven reinicio. Cola de motores locales en `LlamaCppAdapter.control/controlStream` (`local-models/src/llama-adapter.ts`), propiedad de un motor concreto |
| Mecanismo de contexto | EXISTE | `core/system-prompt` (`ctx.systemPrompt`, secciones, waterfall `system-prompt/assemble`), `compaction/*`, `spill/*`, `context/*`, `agent.inject()` |
| Policy / sandbox | EXISTE (sin permiso por tool) | `sandbox/*` incl. `sandbox-windows-acl`, `sandbox-policy` (`setSandboxMode`), `fs/fs-sandbox`, `interaction/permission-presets` (`workspace-write`, `danger-full-access`), `interaction/user-approval` (`ctx.approval`). Gating por llamada vía `tools/pre-execute`; no hay matriz declarativa de permisos por tool. Fork modificó `sandbox/sandbox/src/escalation.ts` |
| Ledger de sesiones | EXISTE | Log JSONL append-only con migraciones `session-format-v*-to-v*`; índice `session-query-sqlite` (FTS5); espejo `session-telemetry` |
| Marks de verificación | FALTA | Sin concepto de mark ni de verifier de resultados (las coincidencias de `verifier` son `session-persistence-jsonl/src/migration-verifier.ts`, PKCE y SSH) |
| Compuerta (evaluador fijo, splits, regla, rollback) | FALTA | Ningún paquete. Solo diseño en `propuestas/arquitectura-self-improving-alaira-2026-11-02.md` y `propuestas/plan-harness-autoevolutivo-os-2026-11-02.md` |

### Userland

| Componente | Estado | Evidencia |
|---|---|---|
| Prompts y skills | PARCIAL | Secciones de prompt (`core/system-prompt`), persona (`preset/persona`), skills (`skill/skill`, `tool-skill` con `digestCatalogEntries()` sha256), `context/agent-instructions`. Versionado: presets retienen revisiones en memoria (`preset/agent-preset-registry`), sin hash de contenido ni persistencia de revisiones antiguas tras reinicio (README, Known Limitations). No hay versionado en git de prompts del usuario |
| Tools (con tests) | EXISTE | `core/tools` (`ctx.tools`, pipeline `tools/pre-execute → execute → post-execute`); cada tool con tests propios, p. ej. `fs/tool-fs/tests/tools.spec.ts` |
| Guards / middleware | EXISTE | `guard/repeat-tool-reminder` (`tools/post-execute`), `guard/timeout-policy`, `experimental/hook-protocol`, `hooks-claude-code`, `hooks-codex`; puntos `agent/pre-step`, `agent/turn-stopping` |
| Subagentes verificadores | PARCIAL | Seam de subagentes (`subagent/subagent` + providers) y `experimental/auto-review` (revisión por modelo antes de ejecutar tools). Ningún subagente dedicado a verificar resultados |
| Perfil de harness por modelo | PARCIAL | Existen perfiles **de motor/modelo**, no de harness: `ModelProfile` (`model-factory.ts`), `ModelDefinition` por SHA-256 (`model-definitions.ts`, `model-definitions.v1.json`), `ExecutionProfile` (`execution-profiles.ts`). Ninguno fija prompts, guards o skills por modelo |

### Drivers

| Componente | Estado | Evidencia |
|---|---|---|
| llama.cpp | EXISTE | `LlamaCppLifecycle` (`llama-engine.ts`: install verificado, GPU por nombre `llamaDeviceId`), `LlamaCppPool` (`llama-pool.ts`), `LlamaCppAdapter extends LlmAdapter`, `ModelProfileFactory` (`model-factory.ts`); registrado como `alaira-llamacpp` (`index.ts`). Evidencia real: `planificacion/evidencias/Native-timing-2026-11-02.json` |
| QVAC | EXISTE | `QvacAdapter extends LlmAdapter` (`qvac-adapter.ts`), `alaira-qvac`; probe/Load/Unload CPU en `planificacion/evidencias/Qvac-load-unload-2026-11-02.json` |
| Ollama | EXISTE | `OllamaLifecycle` (`engines.ts`), `OllamaChatRuntime` (`ollama-chat-runtime.ts`), activación vía `llm-pi-ai` (`activation.ts`). Registro exacto del adaptador de generación `alaira-ollama`: NO VERIFICADO |
| LM Studio (no está en el diagrama) | PARCIAL | `lmstudio-engine.ts`; sin backend real observado (`Auditoria-base-local-2026-11-02.md`) |
| Contrato común de motores locales | PARCIAL | `LocalEngineDriver` y `LocalEngineRegistry` (`engine-registry.ts`, 52 líneas) existen, pero `ChatResidency` sigue importando `LlamaCppAdapter` y `LlamaCppPool` (`chat-residency.ts`) |
| API OpenRouter | EXISTE | `llm/llm-pi-ai` con catálogo OpenRouter (`src/provider-data.generated.ts`, fixture `tests/fixtures/model-listings/openrouter-2026-09-02.json`); fork modificó `adapter.ts`, `catalog.ts`, `config.ts` |
| API DeepSeek | EXISTE | `llm/llm-deepseek`, `llm-deepseek-api-key`, `llm-deepseek-account` |
| CLI Claude Code | EXISTE (upstream) | `subagent/subagent-claude-code` (delegación de una pasada) |
| CLI Codex | EXISTE (upstream) | `subagent/subagent-codex` |
| CLI Cursor | FALTA | Sin integración |
| CLI OpenCode | FALTA como CLI | Solo id `opencode` en el catálogo de `llm-pi-ai` (proveedor de modelos). Conexión posible vía `subagent/subagent-acp` (cliente ACP genérico): NO VERIFICADO con OpenCode real |
| Driver falso | PARCIAL | Modelo: `test-support/llm-mock-server` (HTTP/SSE con fallos), `test-support/llm-replay` (grabación/reproducción). Motores locales: dobles dentro de tests (`chat-residency.spec.ts` `NativeFixture`, fixture SDK QVAC, servidor HTTP mock de llama). No hay un driver falso registrable como motor ni como CLI |

Observación de diseño: hoy los CLIs externos no son proveedores de modelo (`LlmAdapter`) sino **proveedores de subagente**. El índice trata modelo y agente como dos tipos de driver distintos.

### Self-improving

| Componente | Estado | Evidencia |
|---|---|---|
| Proponente intercambiable | FALTA | Solo diseño (`propuestas/plan-harness-autoevolutivo-os-2026-11-02.md` §4.1) |
| Bucle de 5 pasos | FALTA | Ídem |
| Lista de superficies prohibidas | FALTA | Ídem |

## 3. Qué funciona y debe congelarse

Funciona, con evidencia real registrada en `planificacion/evidencias/`:

| Capacidad | Evidencia | Protección automática actual |
|---|---|---|
| Carga/descarga llama.cpp en RTX 2050 (Nemotron, Ornith) | `Native-timing-2026-11-02.json` (carga 52,165 s, VRAM 710→3266→710 MiB), `Ornith-inferencia-2026-11-02.json` | Unitarias con dobles: `local-models/tests/llama-engine.spec.ts`, `llama-adapter.spec.ts`, `chat-residency.spec.ts`. **Ningún smoke con motor real** |
| QVAC probe/Load/Unload en CPU | `Qvac-probe-2026-11-02.json`, `Qvac-load-unload-2026-11-02.json` | `qvac-adapter.spec.ts` con SDK falso |
| Marketplace, biblioteca, descargas con pausa/reanudación, SHA-256, GGUF multipartes | `Entrega-local3-2026-10-25.md`, evidencias de pesos existentes | `library.spec.ts`, `multipart-library.spec.ts`, `download-reuse.spec.ts`, `gguf-shards.spec.ts` |
| Configuración automática (factory GGUF, definiciones por SHA-256, perfiles exportables) | `Factory-2026-10-25.md`, `Profile-guard-phase*-2026-11-02.json` | `model-factory.spec.ts`, `fit-verdict.spec.ts`, `model-verification.spec.ts` |
| Load/Unload explícito por chat y bloqueo de envío sin modelo | `RELEVO-AGENTES.md` (AH-CHAT-LOAD-002) | `chat-residency.spec.ts`; UI: `ui-settings-models/tests/local-chat.client.spec.tsx` |
| Telemetría y subida de sesiones apagadas | `.dsh-home/cordis.patch.yml` (`product-analytics`, `otel`, `session-telemetry-otel`, `desktop-product-telemetry`, `plugin-package-inventory-deepseek` deshabilitados; `session-log-deepseek.enabled: false`) | **Ninguna**: `bundle/web-app/tests/product-analytics.spec.ts` fue modificado por el fork; su cobertura sobre el home NO VERIFICADA |

Total: 16 archivos `*.spec.ts` en `local-models/tests/` (contados) y unos 15 en `ui-settings-models/tests/` (según inspección, NO VERIFICADO uno por uno). `apps/web/tests/built-boot.expected.e2e.ts` solo comprueba la marca Alaira.

**Smoke test mínimo que falta:** arrancar el perfil `web` construido con el home de Alaira, comprobar que la telemetría está apagada en el árbol efectivo, listar motores sin arrancarlos, cargar un modelo GGUF pequeño en llama.cpp, obtener una respuesta y descargarlo verificando que no queda residente. Hoy esa cadena solo está acreditada por ejecuciones manuales registradas.

Estado de verificación: la última instrucción registrada del usuario fue no repetir suites por rutina. La auditoría `Auditoria-base-local-2026-11-02.md` declara el objetivo de base local **no completo**; el build integrado `55685` estaba en curso al escribir esto.

## 4. Deuda técnica y acoplamientos con el upstream

| Id | Deuda | Evidencia | Impacto |
|---|---|---|---|
| D1 | **Ningún commit propio.** HEAD = `1f81c047fc` (upstream `release-dsh-0.2.1-rc.3`); 187 rutas modificadas o nuevas sin commit; único remoto `upstream` con push deshabilitado | `git log`, `git status` | Riesgo de pérdida; sin diff revisable, sin rollback de código, sin ramas para worktrees de candidatos. Bloquea toda garantía de "rollback" |
| D2 | Política de motores acoplada a llama.cpp | `chat-residency.ts` importa `LlamaCppAdapter`, `LlamaCppPool`; cola en `LlamaCppAdapter.control` | Actualizar o añadir motores toca la coordinación (`idea.md`) |
| D3 | `local-models/src/index.ts` de 404 líneas con ramas por proveedor | Rutas `/engine/start`, `/chat/configuration`, `llm/stream` | Punto único de cambio para cada motor |
| D4 | Telemetría apagada solo por patch del home y variables del lanzador | `.dsh-home/cordis.patch.yml`, `Iniciar Harness.ps1`; `product-analytics` tiene `enabled` por defecto `true` | Un home o perfil nuevo sin ese patch reactiva la recolección |
| D5 | Política por defecto `danger-full-access` + `approval: never` | `.dsh-home/cordis.patch.yml` | Incompatible con Remote Control (requiere aprobación de tools peligrosas); necesita política propia por origen |
| D6 | Modificaciones en paquetes centrales del upstream | `git diff --stat`: `core/session/src/known-event-types.ts`, `llm/llm/src/{index,types}.ts`, `llm-pi-ai/src/*`, `sandbox/sandbox/src/escalation.ts`, `api/session-controller/src/*`, `client/ui-conversation/*`, `bundle/web-app/cordis.patch.yml`, workflows `.github/` | Conflictos en cada actualización del upstream; el fork no está aislado en paquetes propios |
| D7 | Paquetes nuevos sin conocer su estado frente a los gates del upstream (cobertura 100% por archivo, docs bilingües, `verify-*`) | `local-models`, `ui-settings-models` nuevos, `apps/local-installer-runtime` | `test:coverage` y `doc-sync` NO VERIFICADOS para el fork |
| D8 | Jobs y workflows no durables | `jobs-local`, `workflow` | Rondas largas de evaluación no pueden apoyarse en ellos tal cual |
| D9 | Sin smoke de extremo a extremo | §3 | Regresiones en la base solo se detectan manualmente |
| D10 | Fin de línea mixto (CRLF) en archivos modificados | Avisos de git en `llm-pi-ai`, `llm`, `session-controller` | Diffs ruidosos; los gates de formato del upstream pueden fallar |
| D11 | Revisiones de presets no persisten tras reinicio | README de `agent-preset-registry` | El linaje de harness necesita almacenamiento propio |

## Preguntas abiertas

1. ¿Se autoriza crear una rama y commits del fork (D1) antes de cualquier implementación? Las specs lo asumen como paso 1 del camino mínimo.
2. ¿LM Studio entra en el alcance de drivers locales aunque no esté en el diagrama? El índice lo incluye como anexo del documento de QVAC y Ollama.
