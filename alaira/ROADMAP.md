# ROADMAP.md — Alaira Harness

> **Histórico.** Las campañas ya corren por DSH con los catálogos `agent-v1`. El estado actual y los siguientes pasos están en [docs/PLAN.md](docs/PLAN.md).

> **Nota del usuario (2026-11-27):** el usuario desea ver el ciclo automejorable con modelos externos y no locales. Mientras esté vigente, la inferencia local queda en pausa y se usa un modelo por API.

**Ruta principal:** el ciclo de `harness.pdf` mejora a un agente que corre dentro de DeepSeek Harness. Detalle en `docs/PLAN.md`; dibujo en `docs/diagramas/alaira-hoy-y-meta.png`.

1. **Tarea real por DSH** con un modelo por API, recibo en `evidencias/`.
2. **Confirmar el costo completo por DSH** (ya está en el código) para que R3 pueda decidir.
3. **Catálogo de tareas de agente** (`agent-v1`) donde la base falle una parte.
4. **Primera campaña por DSH**, editando el prompt.
5. **Skills como superficie** y controles del ciclo con inferencia real.
6. **Local en la RTX 2050** (`alaira-core/scripts/local-model.mjs`) y experimento sellado C0–C2.
