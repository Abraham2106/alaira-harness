# Arquitectura de Alaira: diagnóstico y base de diseño

> **Histórico:** retrata un estado anterior. El estado actual está en [PLAN.md](PLAN.md).

Fecha: 2026-12-07. Rama `rsi-agent-v1`. Objetivo: llegar al perfil mínimo (`routing-minimalist.md`) sobre una base que no se convierta en un tar pit.

## 1. Qué es cada cosa

Hay **dos harnesses** y conviene no mezclarlos:

| | Qué es | Dónde | Regla |
|---|---|---|---|
| **Harness del agente** | DeepSeek Harness (DSH): el loop, las herramientas, el prompt, la compactación. Lo que ve Tinsel. | `packages/`, `apps/cli/` (fork de upstream) | No se edita su código. Se configura con **parches Cordis** (filas YAML) y perfiles. |
| **Meta-harness** | Alaira: evalúa, mide, propone, decide (R1–R5) y promueve perfiles de DSH. | `alaira-core/` (núcleo) y `alaira/` (rondas, Mix, scripts) | Aquí está el riesgo de tar pit. |

El perfil mínimo es un cambio en el **harness del agente**, pero se expresa como **datos** (perfil + parches) que produce y mide el **meta-harness**. Por eso ningún paso del perfil mínimo debería tocar código de DSH: todo cambio es un perfil nuevo con digest, reversible por construcción.

## 2. Cómo lo hacen los labs (patrones que se repiten)

Fuentes al pie. Casi todo lo interno viene de documentación oficial cuando la hay (Claude Code, Gemini CLI, blog de Anthropic) y de análisis de terceros para Codex y OpenCode; los detalles de rutas pueden estar desactualizados.

1. **Núcleo separado de las superficies por un protocolo.** Codex: `codex-core` habla con la UI por una cola de envíos y una cola de eventos (`Op` → `Event`). Gemini CLI: `packages/core` (API, herramientas) y `packages/cli` (interfaz). OpenCode: un servidor HTTP único al que se conectan terminal, web y escritorio.
2. **Registro único de herramientas con validación y permisos antes de ejecutar.** Gemini: `ToolRegistry` busca la herramienta y valida parámetros. Claude Code: los permisos y los hooks pueden bloquear o cambiar una llamada antes de que corra.
3. **Contención fuera del loop del modelo.** Codex ejecuta cada herramienta dentro de un sandbox por sistema operativo, con aprobación previa. El modelo no decide sus límites.
4. **Sesión como flujo de eventos persistido.** Codex guarda la sesión como archivos de eventos (rollouts); de ahí salen la reanudación y la auditoría.
5. **Capa de proveedores intercambiable.** OpenCode separa el proveedor (adaptadores sobre el AI SDK) del motor de sesión.
6. **Loop pequeño, extensiones en capas.** Claude Code: un loop maestro; hooks, skills, MCP y subagentes se agregan alrededor sin cambiar el loop.
7. **Separar al que trabaja del que evalúa.** Anthropic (harness para apps de larga duración): planner, generator y evaluator separados, para evitar el sesgo de autoevaluación; y revisar los supuestos del harness a medida que mejora el modelo.

Patrón común: **un núcleo chico con puertos, adaptadores intercambiables, contención y registro fuera del modelo, y extensiones como datos o capas.**

## 3. Estado actual de Alaira (medido en esta rama)

### Lo que está bien

- **El núcleo tiene puertos.** `alaira-core/src/tasks/ports.ts` define `ModelDriverPort`, `EvaluationRequestPort`, `EvaluationAuthorityPort`; los hosts (`hosts/dsh-sdk`, `hosts/openrouter`, `hosts/loopback-eval`) los implementan.
- **El runner de eficiencia es una máquina de estados sobre un puerto inyectado** (`alaira/eficiencia/round/runner.ts`), probada con dobles, incluida la equivalencia continua/reanudada.
- **Una sola fuente de reglas de dominio para eficiencia** (`round/evidence.mjs`), recibos append-only con identidad por digest de plan.
- **Los cambios a DSH ya son datos**: `profile-patch.ts` compila componentes y prompts a un parche Cordis; DSH no se modifica.
- **La contención ya existe y está probada**: proxy de egress con política, puente bloqueado, auditoría aislada (42/42 en la prueba de dos turnos).

### Problemas (con evidencia)

| # | Problema | Evidencia | Riesgo |
|---|---|---|---|
| P1 | **Tres sistemas de evaluación paralelos**, cada uno con su runner, su formato de recibo, su identidad y su reanudación | Campaña del núcleo (`alaira-core/src/loop/campaign.ts`, ledger/journal), rondas de eficiencia (`alaira/eficiencia/round/*`, `receipts.jsonl`), base de Mix (`alaira/mix/approved-baseline.ts`, `attempts.jsonl`) | Cada corrección hay que hacerla tres veces; los resultados no son comparables entre sistemas |
| P2 | **La ruta oficial de decisión (R1–R5) no pasa por el control de salida** | `alaira/rsi-auditado.mts` le da la llave real a DSH y DSH habla directo con el proveedor. El proxy solo protege eficiencia y Mix | La ruta que promueve perfiles es la menos protegida y sin presupuesto por generación |
| P3 | **DSH se arma en muchos lugares** | `new DshSdkTaskEvaluator` en 6 puntos de entrada vivos (`rsi-auditado`, `rsi-scout`, `prefix-xray`, `bridge-repro`, `eficiencia/round/environment.ts`, `launcher/compose.ts` y `eval-compose.ts`) y 9 scripts de evidencias; el parche de ruta `llm-pi-ai` se arma por concatenación de strings en 4 | Un cambio de proveedor, telemetría o puente se olvida en algún lado |
| P4 | **Constantes duplicadas** | `'stealth/tinsel-alpha'` aparece 13 veces fuera de pruebas; listas de contenido prohibido en 5 archivos | Deriva silenciosa |
| P5 | **Código de experimento dentro de la ruta productiva** | `approved-baseline.ts`: digests de aprobación fijos, nombres de carpeta fijos, banderas `--mix-xref-recovery`, trío de tareas fijo | Cada experimento nuevo agrega ramas; nadie puede borrar nada |
| P6 | **Función dios** | `runCampaign` ocupa ~470 de las 999 líneas de `campaign.ts` | Difícil de probar por partes y de cambiar sin regresiones |
| P7 | **Trabajo sin versionar del que depende código versionado** | `alaira/mix/` entero sin trackear; `rsi-auditado.mts` lo importa | El commit puede quedar roto; dos agentes editan los mismos archivos |
| P8 | **Puntos de entrada sueltos** | 8 scripts en la raíz de `alaira/`, más `recipes/` y `scripts/experiments/` | No hay una forma canónica de correr nada |
| P9 | **Documentación en relevos** | 20+ `RELEVO-*`, `HANDOFF-*`, informes por fecha en `alaira/docs/` | El estado vigente cuesta reconstruirlo |

## 4. Principios para seguir

1. **Un núcleo de evaluación, no tres.** Todo es un *plan* con brazos (base, candidato, control) sobre tareas: Plan → Intento → Recibo → Evidencia → Decisión. Rondas de eficiencia, Mix y campañas son configuraciones del mismo núcleo. R1–R5 es una función de decisión sobre la evidencia, no otro sistema.
2. **Un solo adaptador de DSH.** Solo `EvaluationEnvironment` (o su sucesor en `alaira-core/src/hosts/dsh-sdk`) construye lanzamientos de DSH. Los puntos de entrada lo usan; no lo copian.
3. **Toda llamada real a un proveedor pasa por el gateway de egress.** Incluidas la ruta de campaña y el proponente. Proveedor y llave salen de un registro único (`eficiencia/egress/upstream.ts`, a mover al núcleo).
4. **El perfil es datos.** Componentes, prompts y descripciones de herramientas viven en el perfil, se compilan a parches en un solo lugar (`profile-patch.ts`) y tienen digest. Nunca se edita código de DSH para un experimento.
5. **Experimentos como configuración.** Un experimento nuevo es un JSON de plan; su código, si lo necesita, vive en `experiments/` y el núcleo no lo importa.
6. **Regla de dependencias.** `alaira-core` (núcleo) ← adaptadores (DSH, egress, proveedores) ← puntos de entrada delgados. Nunca al revés.
7. **Contención y medición fuera del alcance del modelo y del proponente** (ver `routing-minimalist.md`).
8. **Cambios reversibles por diseño.** Recibos append-only, identidad por digest, perfiles versionados. Lo "irreversible" se limita a promover un perfil, y eso queda en el ledger con su perfil anterior.

## 5. Antes del perfil mínimo: lo mínimo necesario

No hace falta reescribir nada. Se migra por partes (estrangulamiento), cada paso con las pruebas existentes en verde:

1. **Versionar o aparcar `alaira/mix/`** y acordar con Dot qué archivos son de quién. Sin esto, cualquier refactor pisa trabajo ajeno. (P7)
2. **Poner el gateway delante de la ruta de campaña** (`rsi-auditado.mts` con `EvaluationEnvironment` + proxy en enforce). Es el cambio de mayor valor: la decisión oficial queda protegida y con presupuesto. (P2, P3)
3. **Mover al núcleo el adaptador de DSH y el registro de proveedores**, y hacer que `rsi-scout`, `prefix-xray` y `bridge-repro` los usen o pasen a `experiments/`. (P3, P4, P8)
4. **Agregar el componente de prompt al perfil** (en `profile-patch.ts`, con la prueba de marcador de dos turnos como prueba de superficie). Es lo que el perfil mínimo necesita. (Principio 4)
5. **Unificar el recibo de intento**: el de eficiencia como formato canónico; la base de Mix y la campaña lo emiten. (P1)

Después, sin urgencia: partir `runCampaign` (P6), sacar del camino productivo el código de experimento de Mix (P5) y archivar los relevos con un único `ESTADO.md` vigente (P9).

El paso 2 del plan minimalista (perfil mínimo contra el perfil por defecto en Mix) puede arrancar después de los pasos 1, 2 y 4 de esta lista.

## Fuentes

- Claude Code, cómo funciona y loop del Agent SDK: https://code.claude.com/docs/en/how-claude-code-works.md, https://code.claude.com/docs/en/agent-sdk/agent-loop
- Anthropic, Effective harnesses for long-running agents: https://anthropic.com/engineering/effective-harnesses-for-long-running-agents
- Anthropic, Harness design for long-running application development: https://anthropic.com/engineering/harness-design-long-running-apps
- Gemini CLI core y Tools API: https://geminicli.com/docs/core/, https://google-gemini.github.io/gemini-cli/docs/core/tools-api.html
- Codex (análisis de terceros): https://deepwiki.com/openai/codex/1.3-architecture-overview, https://codex.danielvaughan.com/2026/04/10/codex-cli-internals-queue-pair-guardian-sandbox/
- OpenCode (análisis de terceros): https://deepwiki.com/sst/opencode/1-overview, https://pyshine.com/opencode/
