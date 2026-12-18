# Plan hacia la meta

**Meta:** un agente que corre **dentro de DeepSeek Harness (DSH)** se mejora solo con el ciclo del borrador (`harness.pdf`). Un modelo propone un cambio al perfil, el cambio se prueba con tareas y solo se queda si pasa las 5 reglas de la compuerta (R1–R5). Primero con un modelo por API y después con un modelo local en la RTX 2050.

Dibujo: [diagramas/alaira-hoy-y-meta.png](diagramas/alaira-hoy-y-meta.png) (se edita en el `.excalidraw`).

## Dónde estamos (2026-12-18)

- Las campañas ejecutan el agente de DSH (`host.kind: "dsh-sdk"`), ya sobre **DSH 0.3.0-rc.4** (merge `c3ad553841`).
- **El modelo de las campañas anteriores, `stealth/tinsel-alpha`, ya no existe**: no aparece en los catálogos públicos de Vercel AI Gateway ni de OpenRouter (consultados el 2026-12-18). Esas campañas no se pueden repetir, y la base aprobada de Mix (`--mix-baseline`), fijada a ese modelo, ya no puede correr.
- Configs versionadas en `campanas/dsh-api-v1/`: `free-mix-nemotron-r1.json` y `nemotron-free.json` (modelo vigente `nvidia/nemotron-3.5-lightning-free`, gratis en Vercel) y `mix-guarded-r1.json` (registro, modelo retirado). Las demás son locales y `.gitignore` las excluye.
- Catálogos de tareas de agente: `agent-v1`, `agent-v1-hard`, `agent-v1-mix` y `agent-v1-xl` (`alaira-core/catalogs/`).
- Superficies editables: el prompt, `userland/harness/components.json` y, si el perfil pone `skillSurface`, las skills `userland/skills/<nombre>/SKILL.md` (`c922a23cf6`, `b549825a39`). Con el prompt v2 el proponente también puede borrar una skill, crear una nueva o abstenerse. Cualquier otra superficie ejecutable se rechaza.
- Verificación offline del núcleo (`alaira-core/scripts/verify.mjs`, 2026-12-18, con los frentes de abajo): 788 de 819 pruebas pasan, 0 fallan y 31 se saltan. Vitest de `packages/alaira`: 373 de 388 pasan y 14 se saltan; 1 prueba (`gate.spec.ts`) venció su límite de 5 s con la suite completa y pasa sola 8 de 8. Es **MOCK**, porque no usa ningún modelo real.
- Ensayo offline del ciclo completo a través de DSH 0.3.0-rc.4 (`eficiencia/testing/history-e2e.mts`, modelo guionado que responde JSON vacío): en cada brazo, control e historial, se auditaron 8 tareas, pasaron 0 y no hubo promoción. Es lo esperado con ese modelo. Es **MOCK**.
- Campañas reales anteriores: se arrancaron 24. De ellas, 14 terminaron en `EVALUATION_FAILED` y 9 en rechazo; no hubo ninguna promoción. Son datos **REAL** previos al protocolo v2.

## Hecho desde el plan del 2026-12-17 (probado solo con MOCK)

- **Límite de tokens de entrada por tarea** (`run.taskTokenBudget`, `e202ec09d5`), ahora también en la **ruta auditada** que usan las campañas reales. El host corta la tarea con el puente `hosts-patches/sdk-workspace-evaluation-policy-v3.mjs`: antes de despachar una llamada que pasaría el presupuesto, cancela el turno sin abrir el stream. La tarea cuenta como fallo del modelo (`task-token-budget`) y conserva su auditoría de política. Los puentes v1 y v2 no cambian, así que las campañas sin presupuesto conservan su huella.
- **Rollback sellado reparado** (`e2818b2914`): el presupuesto sellado registra una política de decisión por cada par de comparación. Antes, toda reversión sellada se rechazaba.
- **Costo honesto** (`61dab50542`): si una operación quedó abandonada, el gasto se informa como cota inferior y no como total.
- **Sincronización con upstream 0.3.0-rc.4**, con los pins de integridad del kernel regenerados.
- **Frenos quitados (2026-12-18):** las campañas de Mix ya no exigen `tinsel`; la ruta de DSH declara la ventana de contexto de `model.contextWindow` (1 048 576 si se omite), y las campañas `free-` comprueban al arrancar que esa ventana quepa en la que anuncia el catálogo.
- **Proponente v2** (`run.proposer.prompt`): ya no presupone una falla; prefiere borrar o acortar, luego cambiar una instrucción contradicha, y luego no cambiar nada. `{"patches":[]}` es una abstención, que no cuenta como violación. Cada parche nombra el grupo de fallas que ataca, o `simplify`. Las campañas nuevas usan v2; un manifiesto sin el campo se reanuda como v1. Detalle en [el núcleo](../../alaira-core/README.md#proposer-prompt-v2).
- **Componentes de ayuda** en `components.json`: `budgetMeter` muestra al modelo los tokens usados contra `run.taskTokenBudget` y solo se acepta si la campaña tiene presupuesto; `exitCheck` agrega una vez por tarea un recordatorio de verificar antes de terminar. Son plugins fijos con su sha256 (`hosts-patches/budget-meter.mjs`, `exit-check.mjs`); no agregan herramientas. La identidad del perfil los nombra por ruta relativa al repo, así que no depende de dónde esté el checkout. Sin componentes de ayuda, los bytes y las huellas son idénticos a `83cdba7d36` (406 de 406 comparaciones).
- **Compuerta gamma-4** (`gate.kappa`, opcional): R1 también acepta un candidato que no baja en ninguna partición y es más barato por el margen kappa o más chico; R3 queda anclado al costo de la primera base. Sin `kappa` todo sigue en gamma-3, con los mismos bytes (prueba dorada contra `83cdba7d36`). Detalle en [el núcleo](../../alaira-core/README.md#gate-gamma-4).
- **Solo evaluar** (`run.evaluationOnly`): mide el perfil inicial y termina con `evaluation_only` sin crear proponente; `rsi-auditado.mts` sale con 0 y `outcome: "evaluated"`.
- **Eficiencia en reportes:** tokens por tarea resuelta en cada partición, como cota inferior si falta costo, y aciertos por familia de tarea. No entra en la compuerta.
- **Experimento del harness completo frente al mínimo:** dos configs `free-harness-arms-{full,minimal}.json` en modo solo evaluar, con nemotron y N=10 ([HARNESS-ARMS.md](../campanas/dsh-api-v1/HARNESS-ARMS.md)).
- **Calculadora de potencia** ([POWER.md](../eficiencia/POWER.md)), cálculo binomial exacto sin inferencia.

## Qué dice la investigación (resumen)

- **FreeHand** (Microsoft Research, arXiv 2612.02442): con modelos de punta, un harness mínimo le ganó a los oficiales (+5,1 puntos de media, 45% menos costo, también contra DSH). Con modelos menores se invierte: los harnesses con presets ganan por 5,1 a 6,7 puntos. Son cifras de los autores, sin réplica independiente.
- **HarnessTax** (arXiv 2612.05657): con el modelo fijo, el harness casi no mueve el éxito pero sí el costo, hasta 2,1× a 5,1×.
- **Jain, "Are Harnesses Worth the Cost?"** (martinfowler.com, oct 2026, N=10): el modelo débil pasó de 3/10 a 10/10 con harness; el fuerte sacó 10/10 en ambos brazos, pero con harness costó 6,6×.
- **Phantom Guardrails** (arXiv 2607.13083): si al proponente se le dice que arregle una falla, tiende a inventar reglas. Por eso el prompt v2 pone primero quitar y abstenerse.
- **Sutton, "The Bitter Lesson"** (2019) es el argumento general detrás de FreeHand.

Consecuencias en el código: la compuerta gamma-4 deja ganar a lo más barato o más chico, y no solo a lo que sube el puntaje. El proponente puede podar y también encender ayuda. El experimento de brazos mide la inversión con nuestro modelo (nemotron).

## Cuánto puede detectar cada N (cálculo exacto, sin inferencia)

- **R1 sin margen** acepta un candidato sin efecto real cerca del 29% de las veces (0,288 a N=5), con cualquier N. Con una mejora real de 5 puntos acepta solo el 51% a N=5 en agent-v1-mix.
- Para detectar **5 puntos** hacen falta unos 1250 resultados por brazo: N≈70 en las 18 tareas evaluadas de agent-v1-mix, o N≈21 con un catálogo nuevo de 80 tareas únicas.
- Los brazos del harness a N=10 (180 resultados por brazo) detectan unos **13,5 puntos**; para 10 puntos hace falta N≈18.

## Siguientes pasos, en orden

1. **Base de Mix con el modelo vigente**: `campanas/dsh-api-v1/free-mix-nemotron-r1.json` (agent-v1-mix, protocolo v2, N=5, ventana de 1 000 000 y `taskTokenBudget` de 1 000 000), con `ALAIRA_PROVIDER=vercel` y `ALAIRA_MINIMAL_PERSONA=1`. Antes, `rsi-auditado.mts --mix-preflight <config>` lo ensaya sin clave. Usa la API real y requiere la autorización del usuario. Como es una campaña nueva, arranca con el prompt v2 salvo que la config ponga `"prompt": "v1"`.
   - Por qué 1 000 000: en 141 tareas reales de 16 campañas anteriores (sobre todo con `tinsel`), la entrada por tarea tuvo mediana de 45 mil tokens, p90 de 402 mil y máximo de 6,3 millones. Con ese corte se habrían detenido 1 de 109 tareas aprobadas y 4 de 32 no aprobadas, y se habría ahorrado el 27% de la entrada. Recalibrar con la primera corrida de nemotron.
2. **Brazos del harness** (`free-harness-arms-full.json` y luego `free-harness-arms-minimal.json`, uno tras otro). Usa la API real y requiere autorización. A N=10 solo distingue diferencias de unos 13,5 puntos.
3. **Decidir la compuerta para las campañas reales:** si usan `gate.kappa`, y si R1 necesita un margen. Con N=5 en agent-v1-mix, R1 no distingue una mejora de 5 puntos del ruido (ver arriba). Opciones: subir N, o armar un catálogo nuevo de 80 tareas únicas con su propia semilla, sin tocar los catálogos actuales.
4. **Primera campaña con skills y componentes como superficie editable**, con la misma base, para comparar contra solo-prompt.

## En pausa

- Inferencia local en la RTX 2050 y el experimento sellado C0–C2. Siguen en pausa por la nota del usuario en `../ROADMAP.md`.
- Evaluación de productos, calibración de jueces, limpieza del fork e interfaz.

Las notas de relevo anteriores están en `../archivo/relevos/`.
