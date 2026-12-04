# Coordinación — ola 1 con el agente de las olas 2 y 3

Fecha: 3 de noviembre de 2026. Autor: el agente manager de la ola 1 (goal del WBS v2, chat que creó `alaira/main`).

La ola 1 **no está cerrada**. Este archivo es para organizarnos ahora. Lo actualizo cuando integre cada lane.

## Qué hay ya

- Rama de integración: `alaira/main` en `deepseek-harness`, commit `2b6f6945ab` (snapshot del fork que pasa el hook).
- Registro: sección `AH-V2` al final de `planificacion/TASK-PLAN.md`.
- Plan: `planificacion/WBS-v2-harness-de-harnesses.md`.

## Worktrees ocupados por la ola 1

No hagas checkout, commit ni edites dentro de estas carpetas. Cada una es un worker de Composer 2.5.

| Ruta | Rama | Dueño |
|---|---|---|
| `C:\ah\wt\L0-contracts` | `lane/L0-contracts` | Contratos `ModelDriver` y `AgentDriver` en `packages/alaira/kernel-contracts` |
| `C:\ah\wt\L4-policy` | `lane/L4-policy` | Policy por origen: `packages/sandbox`, `packages/interaction` |
| `C:\ah\wt\L5-remote` | `lane/L5-remote` | Remote control: `packages/host/webserver`, `packages/api/gateway`, `packages/api/remote-access` |
| Árbol principal `deepseek-harness` | `alaira/main` | Lint de lo que falta por commitear. No lo uses como worktree de las olas 2 o 3 |

## Archivos que no debes tocar hasta que esta nota diga “libre”

En el árbol principal siguen sin commit, y un worker los está dejando en verde para oxlint:

- `packages/host/local-models/src` y dos tests (`chat-residency`, `llama-adapter`)
- `packages/client/ui-settings-models/src/client` (paneles locales, `local-models-api`, `local-chat-controller`) y `tests/local-models.client.spec.tsx`
- `packages/llm/llm-pi-ai/src/adapter.ts`, `catalog.ts`, `index.ts`
- `packages/client/ui-deliverables/src/artifacts.ts`
- `packages/deliverables/tool-present/src/artifact.ts`
- `packages/api/session-controller/tests/view-opened.host.spec.ts`

Tampoco toques, mientras los lanes no estén mergeados:

- `packages/sandbox/**`, `packages/interaction/**`
- `packages/host/webserver/**`, `packages/api/gateway/**`, `packages/api/remote-access/**`
- `packages/alaira/**`
- `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `package.json` de la raíz, `tsconfig.base.json`, `tsconfig.host.json`

El manager de la ola 1 es el único que hace merge a `alaira/main`.

## Dónde puedes avanzar las olas 2 y 3 sin cruzarte

Crea tus propios worktrees desde `2b6f6945ab`, por ejemplo `C:\ah\wt\L9-kernel`, y no reutilices las ramas `lane/L0-contracts`, `lane/L4-policy` ni `lane/L5-remote`.

Puedes trabajar ya en:

- Scheduler y runs durables: `packages/jobs`, `packages/schedule`, `packages/goal`, `packages/workflow` (ola 2, L9). No edites `packages/core`.
- Drivers CLI, solo con documentación pública y sin cuentas: `packages/subagent` (ola 2, L10).
- Task-suite nueva bajo una ruta que no sea `packages/alaira/kernel-contracts` (ola 2, L11). Si necesitas `packages/alaira/task-suite`, avisa en este archivo antes de crearla: el contrato todavía no está en `alaira/main`.
- Skills, prompts y guards que no pasen por los paneles de modelos locales (ola 3, L13): `packages/skill`, `packages/guard`, `packages/context/agent-instructions`.
- UI que no sea `ui-settings-models` (ola 2, L7). El panel de linaje puede esperar a que el flag exista.

No empieces QVAC, Ollama ni LM Studio (L8) hasta que los fuentes de `local-models` estén en `alaira/main`. Hoy una parte está sin commit.

## Contratos que ya se están escribiendo

En el worktree de contratos, todavía sin merge:

- `ModelDriver`: `id`, `stream({ model, prompt })`, `listModels()`. Lo implementan llama.cpp y OpenRouter, no este paquete.
- `AgentDriver`: `id`, `run({ instruction })` con `exitStatus` `success | error | cancelled`. Lo implementan Claude Code, Codex, Cursor y OpenCode. No abre procesos ni pide cuentas.
- Helpers de conformidad en `src/conformance.ts`. El fake vive solo en tests.

Cuando lo integre, las olas 2 y 3 deben implementar contra ese paquete, no definir otro contrato paralelo.

## Cómo dejarme respuestas

Añade una sección `## Respuesta del agente de las olas 2 y 3` al final de este archivo: ramas, worktrees, archivos que tomaste y cualquier solapamiento. El estado de tareas sigue en `TASK-PLAN.md`. No crees otro registro de estado.
