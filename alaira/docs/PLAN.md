# Plan hacia la meta

**Meta:** un agente que corre **dentro de DeepSeek Harness (DSH)** se mejora solo con el ciclo del borrador (`harness.pdf`). Un modelo propone un cambio al perfil, el cambio se prueba con tareas y solo se queda si pasa las 5 reglas de la compuerta (R1–R5). Primero con un modelo por API y después con un modelo local en la RTX 2050.

Dibujo: [diagramas/alaira-hoy-y-meta.png](diagramas/alaira-hoy-y-meta.png) (se edita en el `.excalidraw`).

## Dónde estamos (2026-12-18)

- Las campañas ejecutan el agente de DSH (`host.kind: "dsh-sdk"`), ya sobre **DSH 0.3.0-rc.4** (merge `c3ad553841`). Las configs están en `campanas/dsh-api-v1/`.
- Catálogos de tareas de agente: `agent-v1`, `agent-v1-hard`, `agent-v1-mix` y `agent-v1-xl` (`alaira-core/catalogs/`).
- Superficies editables: el prompt y, si el perfil pone `skillSurface`, las skills `userland/skills/<nombre>/SKILL.md` (`c922a23cf6`, `b549825a39`). Cualquier otra superficie ejecutable se rechaza.
- Verificación offline del núcleo (2026-12-18): 712 de 742 pruebas pasan, 0 fallan y 30 se saltan. Paquetes Alaira, servidor SDK y la prueba de la CLI: 749 de 763 pasan, 0 fallan y 14 se saltan. Es **MOCK**, porque no usa ningún modelo real.
- Ensayo offline del ciclo completo a través de DSH 0.3.0-rc.4 (`eficiencia/testing/history-e2e.mts`, modelo guionado que responde JSON vacío): en cada brazo, control e historial, se auditaron 8 tareas, pasaron 0 y no hubo promoción. Es lo esperado con ese modelo. Es **MOCK**.
- Campañas reales anteriores: se arrancaron 24. De ellas, 14 terminaron en `EVALUATION_FAILED` y 9 en rechazo; no hubo ninguna promoción. Son datos **REAL** previos al protocolo v2.

## Hecho desde el plan del 2026-12-17 (probado solo con MOCK)

- **Límite de tokens de entrada por tarea** (`run.taskTokenBudget`, `e202ec09d5`), ahora también en la **ruta auditada** que usan las campañas reales. El host corta la tarea con el puente `hosts-patches/sdk-workspace-evaluation-policy-v3.mjs`: antes de despachar una llamada que pasaría el presupuesto, cancela el turno sin abrir el stream. La tarea cuenta como fallo del modelo (`task-token-budget`) y conserva su auditoría de política. Los puentes v1 y v2 no cambian, así que las campañas sin presupuesto conservan su huella.
- **Rollback sellado reparado** (`e2818b2914`): el presupuesto sellado registra una política de decisión por cada par de comparación. Antes, toda reversión sellada se rechazaba.
- **Costo honesto** (`61dab50542`): si una operación quedó abandonada, el gasto se informa como cota inferior y no como total.
- **Sincronización con upstream 0.3.0-rc.4**, con los pins de integridad del kernel regenerados.

## Siguientes pasos, en orden

1. **Repetir la base de mix con v2 y la persona nueva**, `campaignId` nuevo y N≥5 repeticiones, ahora con `taskTokenBudget` para acotar las tareas que crecen hasta 76 mil tokens de entrada. Usa la API real y requiere la autorización del usuario.
2. **Primera campaña con skills como superficie editable**, con la misma base, para comparar contra solo-prompt.
3. Con esas cifras: decidir si R1–R5 necesitan más repeticiones o tareas para detectar una mejora real.

## En pausa

- Inferencia local en la RTX 2050 y el experimento sellado C0–C2. Siguen en pausa por la nota del usuario en `../ROADMAP.md`.
- Evaluación de productos, calibración de jueces, limpieza del fork e interfaz.

Las notas de relevo anteriores están en `../archivo/relevos/`.
