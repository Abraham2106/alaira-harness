# 00 — Índice de especificaciones (Fase 1, pendiente de aprobación)

Fuente de componentes: diagrama de arquitectura del 3 de noviembre de 2026. Estado de cada caja: [00-estado-actual.md](00-estado-actual.md). Cada archivo `NN-*.md` seguirá la plantilla de 11 secciones acordada.

Orden: por dependencias reales. Un archivo solo depende de números menores, salvo la lectura de [02-DEUDA.md](02-DEUDA.md) y [29-roadmap.md](29-roadmap.md), que se mantienen vivos.

**MVP** = camino mínimo viable: base congelada con smoke test, interfaz de provider con driver falso, llama.cpp y OpenRouter, y Remote Control mínimo. Todo lo demás va después; el self-improving va apagado por defecto (`alaira.selfImproving.enabled = false`).

## Decisiones de agrupación

- **Fusionada:** "Lista de superficies prohibidas" va en el mismo documento que las superficies editables (17). Son el complemento exacto una de la otra; separarlas permitiría que divergieran.
- **Fusionada:** observabilidad y logs con el ledger de sesiones (08). El log de sesiones ya es la fuente de observabilidad; un documento aparte duplicaría el esquema.
- **Partida:** "Ledger de sesiones + marks" se divide en ledger de sesiones y auditoría (08, MVP, existe) y marks con ledger de experimentos (24, falta). Tienen estados y urgencias distintos.
- **Partida:** "Compuerta" se divide en evaluador y splits (25) y regla, promoción y rollback (26). Es la pieza de mayor riesgo y la que el agente nunca puede tocar.
- **Partida:** "Locales" se divide en contrato de motores con llama.cpp (05, MVP) y QVAC, Ollama y LM Studio (12). llama.cpp es el único con evidencia GPU real.
- **Partida:** "Harnesses CLI" se divide en contrato común (15) y adaptadores por CLI (16). El parser, la versión fijada y los fixtures son comunes; la fragilidad es por CLI.
- **Separados de forma deliberada:** "Mecanismo de contexto" (kernel, 14) y "Prompts y skills" (userland, 19). El kernel aporta el mecanismo y el userland la política; mezclarlos rompería la regla de que el agente solo edita userland.
- **Nuevo tipo de driver:** el contrato de interfaces (03) distingue **driver de modelo** (`LlmAdapter`: tokens en streaming) de **driver de agente** (seam de subagente: un turno delegado con sus propias tools). Hoy los CLIs son lo segundo.

## Índice

| # | Archivo | Propósito | Depende de | Lo usan | Estado F0 | MVP |
|---|---|---|---|---|---|---|
| 01 | [01-base-congelada-y-smoke.md](01-base-congelada-y-smoke.md) | Rama y commits del fork, lista de comportamientos congelados y smoke test de extremo a extremo | 00 | todos | FALTA (D1, D9) | ✅ |
| 02 | [02-DEUDA.md](02-DEUDA.md) | Registro vivo de deuda aceptada y por pagar, con dueño y spec que la resuelve | 00 | todos | D1–D11 en 00 | ✅ |
| 03 | [03-interfaces-del-kernel.md](03-interfaces-del-kernel.md) | Contratos de driver de modelo, driver de agente, tool, sesión y evento, mapeados a `LlmAdapter`, seam de subagente, `ctx.tools` y `SessionEventMap` | 01 | 04–28 | PARCIAL (existen en upstream sin contrato Alaira) | ✅ |
| 04 | [04-driver-falso.md](04-driver-falso.md) | Driver de modelo y de agente deterministas, registrables, para tests y smoke sin GPU ni red | 03 | 05, 06, 10, 15, 22, 25 | PARCIAL (`llm-mock-server`, `llm-replay`) | ✅ |
| 05 | [05-drivers-locales-contrato-y-llamacpp.md](05-drivers-locales-contrato-y-llamacpp.md) | Contrato `LocalEngineDriver`, registro, cola común fuera de llama.cpp y driver llama.cpp congelado | 01, 03, 04 | 12, 13, 18 | EXISTE con acoplamiento (D2, D3) | ✅ |
| 06 | [06-drivers-api-openrouter-deepseek.md](06-drivers-api-openrouter-deepseek.md) | OpenRouter y DeepSeek vía `llm-pi-ai` y `llm-deepseek`: credenciales, catálogo, límites, coste | 03, 04 | 18, 27 | EXISTE | ✅ |
| 07 | [07-policy-sandbox.md](07-policy-sandbox.md) | Política por origen de sesión (local, remoto, evaluación), clases de tools peligrosas, aprobación | 01, 03 | 09, 10, 15, 25 | EXISTE sin permiso por tool (D5) | ✅ |
| 08 | [08-ledger-de-sesiones-y-auditoria.md](08-ledger-de-sesiones-y-auditoria.md) | Log de sesiones existente, log de auditoría de acciones remotas y administrativas, observabilidad | 03 | 10, 22, 24, 28 | EXISTE (sesiones); FALTA auditoría | ✅ |
| 09 | [09-seguridad-modelo-de-amenazas.md](09-seguridad-modelo-de-amenazas.md) | Activos, fronteras de confianza, amenazas (acceso remoto, CLIs externos, inyección, reward hacking) y controles | 07, 08 | 10, 15, 16, 25–28 | FALTA | ✅ |
| 10 | [10-remote-control-tailscale.md](10-remote-control-tailscale.md) | Escucha solo en la IP de Tailscale, token propio, ACL, aprobación remota de tools peligrosas, auditoría completa | 04, 07, 08, 09 | 11 | PARCIAL (gateway, RBAC); FALTA Tailscale | ✅ (mínimo) |
| 11 | [11-ui-local.md](11-ui-local.md) | Cambios de UI: selección de drivers, estado de remote control, panel de linaje (detrás de flag) | 05, 06, 10 | 28 | EXISTE | |
| 12 | [12-drivers-locales-qvac-ollama-lmstudio.md](12-drivers-locales-qvac-ollama-lmstudio.md) | QVAC, Ollama y LM Studio sobre el contrato de 05 | 05 | 18 | EXISTE (LM Studio PARCIAL) | |
| 13 | [13-scheduler-y-runs-durables.md](13-scheduler-y-runs-durables.md) | Runs durables para trabajo largo (rondas, lotes de evaluación) sobre sesiones; cola de GPU; prioridad del usuario | 03, 05, 08 | 22, 25, 28 | PARCIAL (D8) | |
| 14 | [14-mecanismo-de-contexto.md](14-mecanismo-de-contexto.md) | Mecanismo del kernel: secciones de prompt, inject, compaction, spill; qué parámetros expone al userland | 03 | 17, 19 | EXISTE | |
| 15 | [15-drivers-cli-contrato-comun.md](15-drivers-cli-contrato-comun.md) | Contrato de driver de agente CLI: versión fijada, parser único, eventos en streaming, permisos, fixtures grabados, términos de uso | 03, 04, 07, 09 | 16, 27 | PARCIAL (`subagent-*`) | |
| 16 | [16-drivers-cli-adaptadores.md](16-drivers-cli-adaptadores.md) | Adaptadores Claude Code, Codex, Cursor, OpenCode; matriz de capacidades y versiones | 15 | 27 | Claude Code y Codex EXISTEN; Cursor y OpenCode FALTAN | |
| 17 | [17-userland-superficies-y-prohibidas.md](17-userland-superficies-y-prohibidas.md) | Manifiesto de superficies editables y lista cerrada de superficies prohibidas, con su aplicación técnica | 03, 07, 14 | 18–21, 25–28 | FALTA | |
| 18 | [18-perfil-de-harness-por-modelo.md](18-perfil-de-harness-por-modelo.md) | Perfil de harness por identidad de modelo (prompts, guards, skills, contexto) como overlay Cordis versionado con hash | 05, 06, 12, 17 | 19–21, 25–28 | PARCIAL (perfiles de motor, no de harness) | |
| 19 | [19-prompts-y-skills.md](19-prompts-y-skills.md) | Prompts y skills como superficie versionada en git y por perfil | 14, 17, 18 | 27, 28 | PARCIAL | |
| 20 | [20-tools-con-tests.md](20-tools-con-tests.md) | Requisitos para que una tool de userland sea editable o creable: tests obligatorios, presentación, permisos | 03, 07, 17 | 27, 28 | EXISTE (upstream) | |
| 21 | [21-guards-middleware.md](21-guards-middleware.md) | Guards como superficie editable: límites de bucles, redirección tras error, comprobación antes de cerrar turno | 03, 17, 18 | 27, 28 | EXISTE | |
| 22 | [22-task-suite-y-verifiers.md](22-task-suite-y-verifiers.md) | Batería propia de tareas con verifiers deterministas por tarea, controles negativos y entorno desechable | 04, 07, 08, 13 | 23, 25 | FALTA | |
| 23 | [23-subagentes-verificadores.md](23-subagentes-verificadores.md) | Subagentes que revisan resultados dentro de una tarea (userland), sin autoridad de promoción | 15, 21, 22 | 28 | PARCIAL (`auto-review`) | |
| 24 | [24-marks-y-ledger-de-experimentos.md](24-marks-y-ledger-de-experimentos.md) | Marks emitidos solo por verifiers y ledger append-only de rondas, candidatos y decisiones | 08, 22 | 25–28 | FALTA | |
| 25 | [25-compuerta-evaluador-y-splits.md](25-compuerta-evaluador-y-splits.md) | Evaluador fijo, splits held-in, held-out y sealed, repeticiones, presupuestos, aislamiento | 07, 13, 17, 22, 24 | 26, 28 | FALTA | |
| 26 | [26-compuerta-regla-promocion-rollback.md](26-compuerta-regla-promocion-rollback.md) | Regla Δin ≥ 0, Δho ≥ 0, max > 0, auditoría sealed, puntero durable de revisión activa y rollback | 18, 24, 25 | 28 | FALTA | |
| 27 | [27-proponente-intercambiable.md](27-proponente-intercambiable.md) | Contrato del proponente (mismo modelo, API o CLI) con entrada y salida en worktree; edit = hipótesis mínima | 06, 15, 16, 17, 24 | 28 | FALTA | |
| 28 | [28-bucle-self-harness.md](28-bucle-self-harness.md) | Orquestación de los 5 pasos (evaluar, minar, proponer, validar, promover), flag y límites del paper | 13, 22–27 | 11 | FALTA | |
| 29 | [29-roadmap.md](29-roadmap.md) | Secuencia de implementación, hitos, tamaños S/M/L y criterios de salida por hito | todos | — | — | ✅ (sección MVP) |

## Camino mínimo viable

```mermaid
flowchart LR
    S01["01 base + smoke"] --> S03["03 interfaces"]
    S03 --> S04["04 driver falso"]
    S04 --> S05["05 llama.cpp"]
    S04 --> S06["06 OpenRouter"]
    S03 --> S07["07 policy"]
    S03 --> S08["08 ledger y auditoría"]
    S07 --> S09["09 seguridad"]
    S08 --> S09
    S09 --> S10["10 remote control mínimo"]
```

Criterio de salida del MVP (detalle en 29): smoke test verde en el perfil de Alaira; telemetría apagada comprobada por test; llama.cpp y OpenRouter pasando la misma suite de contrato que el driver falso; Remote Control accesible solo por la IP de Tailscale con token, ACL, aprobación de tools peligrosas y auditoría.

## Fuera del MVP, en orden

1. 11, 12, 13, 14: completar clientes, motores y kernel.
2. 15, 16: drivers CLI (los más frágiles; necesitan fixtures grabados antes de usarse).
3. 17–21: userland declarado y perfil por modelo. Sin 17 no puede existir ningún edit automático.
4. 22–28: self-improving, apagado por defecto. 22 (task-suite) es el bloqueante real: sin verifiers fiables la compuerta no significa nada.

## Pendiente de aprobación

- Ubicación en `docs/specs/` de la carpeta del proyecto, fuera del repo público (motivos en 00-estado-actual).
- Las fusiones y particiones de arriba.
- Incluir LM Studio en 12 aunque no esté en el diagrama.
- Paso 1 de 01: crear rama y commits del fork (pregunta abierta 1 de 00-estado-actual).
