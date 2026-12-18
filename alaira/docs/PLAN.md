# Plan hacia la meta

**Meta:** un agente que corre **dentro de DeepSeek Harness (DSH)** se mejora solo con el ciclo del borrador (`harness.pdf`). Un modelo propone un cambio al perfil, el cambio se prueba con tareas y solo se queda si pasa las 5 reglas de la compuerta (R1–R5). Primero con un modelo por API y después con un modelo local en la RTX 2050.

Dibujo: [diagramas/alaira-hoy-y-meta.png](diagramas/alaira-hoy-y-meta.png) (se edita en el `.excalidraw`).

## Dónde estamos (2026-12-17)

- Las campañas ya ejecutan el agente de DSH (`host.kind: "dsh-sdk"`). Las configs están en `campanas/dsh-api-v1/`.
- Catálogos de tareas de agente: `agent-v1`, `agent-v1-hard`, `agent-v1-mix` y `agent-v1-xl` (`alaira-core/catalogs/`).
- Hoy solo se puede editar el prompt. `alaira-core/src/launcher/compose.ts` rechaza en DSH cualquier artefacto que no sea un prompt, así que las skills todavía no se pueden editar.
- Verificación offline del núcleo: 687 de 717 pruebas pasan y 30 se saltan. Es **MOCK**, porque no usa ningún modelo real.
- Campañas: se arrancaron 24. De ellas, 14 terminaron en `EVALUATION_FAILED` y 9 en rechazo; no hubo ninguna promoción. Son datos **REAL**.

**Bloqueo (hasta este commit):** el agente cierra su turno en DSH con un texto de avance y no con la respuesta JSON pedida. Con el protocolo v1 eso contaba como error, la base no se completaba (`baseline_incomplete`) y la compuerta no decidía.

## Hecho en este commit (probado solo con MOCK)

- **Protocolo v2 por omisión** en campañas nuevas (`launcher/compose.ts`). Una respuesta que no es JSON cuenta como fallo del modelo. Una campaña ya empezada conserva el protocolo que grabó.
- **Contrato de cierre** en la persona mínima (`campanas/dsh-api-v1/minimal/userland/prompts/base.txt`): el último mensaje es solo la respuesta en el formato pedido. Para usarlo hace falta un `campaignId` nuevo, porque reanudar conserva el perfil sembrado.
- **"Cerró con texto de avance"** queda registrado como `closed-with-progress-text` y el proponente ve un resumen corto de la respuesta, solo en held-in.
- **Reintento ante 429:** hasta 2 veces, respetando `Retry-After`, en el gateway del agente (`eficiencia/egress/proxy.ts`) y en el cliente del proponente (`hosts/openrouter-proposer/client.ts`).
- **Tope de 16 KiB para `read`** (`hosts-patches/evaluation-tool-output.cordis.patch.yml`, opción `toolOutputCap`), apagado: en `am-sum-03-ingest` cada archivo mide unos 900 B, así que no cambia esa tarea, y encenderlo cambia la huella del evaluador.

## Siguientes pasos, en orden

1. **Repetir la base de mix con v2 y la persona nueva**, `campaignId` nuevo y N≥5 repeticiones. Usa la API real y requiere la autorización del usuario.
2. **Límite de tokens por tarea.** El tope actual es por campaña (`loop/campaign.ts`), así que una tarea puede llegar a 76 mil tokens de entrada. El contexto crece porque DSH reenvía el historial en cada llamada. Registrar también el tamaño de cada resultado en `egress.jsonl`.
3. **Skills como superficie editable** en `compose.ts`.
4. **Sincronizar con upstream 0.3.0** más adelante, en un worktree aparte.

## En pausa

- Inferencia local en la RTX 2050 y el experimento sellado C0–C2. Siguen en pausa por la nota del usuario en `../ROADMAP.md`.
- Evaluación de productos, calibración de jueces, limpieza del fork e interfaz.

Las notas de relevo anteriores están en `../archivo/relevos/`.
