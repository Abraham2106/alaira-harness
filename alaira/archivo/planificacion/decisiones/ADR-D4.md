# D4 — Raíz de composición propia fuera del fork

Fecha: 2026-11-16. Adoptada por el usuario a partir de la propuesta P1 de [docs/proyecto/02-arquitectura.md](../../docs/proyecto/02-arquitectura.md) §9.

## Contexto

Hoy la campaña se compone dentro de un plugin de DSH: `packages/alaira/self-improving/src/host-start.ts`, de más de 700 líneas. El bucle, la compuerta y el evaluador corren en el mismo proceso que el agente que se evalúa, y el arranque depende de la configuración Cordis del producto. Además hay scripts sueltos (`scripts/alaira-native-baseline.mjs`, `scripts/alaira-protocol-run.ts`) que componen lo mismo de otra forma.

## Alternativas

1. **Mantener la composición en el plugin de DSH.** Es lo que existe. Mantiene acoplados el ciclo y el producto, y deja código Alaira en el fork.
2. **Raíz de composición propia.** Un ejecutable `alaira`, fuera del fork, que conecta núcleo, evaluador SDK, almacenes y sumideros de eventos. Adoptada.
3. **Varias raíces por caso de uso** (una por script). Es la situación de hecho con los scripts; produce duplicación.

## Decisión

Existe un único punto de composición de campañas, fuera de `deepseek-harness`: el lanzador `alaira`. Recibe un archivo de configuración validado con `schema.ts`, construye los adaptadores concretos y ejecuta la campaña en su propio proceso. Es el único código que conoce implementaciones concretas.

El plugin de DSH conserva solo lo que debe vivir dentro del producto: drivers de modelos locales, política de herramientas, auditoría y tarjetas de UI. Para lanzar una campaña desde la interfaz, el plugin invoca al lanzador como proceso aparte; no compone la campaña él mismo.

## Consecuencias

- El evaluador y la regla de aceptación dejan de compartir proceso con el agente evaluado.
- `host-start.ts` se reduce o desaparece; el delta del fork disminuye.
- Los scripts sueltos se sustituyen por el lanzador.
- Hay que definir el formato de configuración y versionarlo.
- La campaña debe tomar el bloqueo de GPU existente o negarse a empezar, porque el producto y la campaña no pueden cargar modelos a la vez.

## Tareas afectadas

Etapa E7a de [06-plan-de-etapas.md](../../docs/proyecto/06-plan-de-etapas.md); brecha B1 y deuda D1.

## Evidencia

**Estado: Parcial: cumplida con dobles de prueba; falta la campaña con modelo real (2026-11-16, alaira-core 220dff9).**

- Lanzador `alaira` (`src/launcher/`, `bin/alaira.ts`) fuera de `deepseek-harness`: configuración versión 1 validada (automejora apagada salvo `enabled: true`, sin respaldo de GPU, telemetría solo apagada), `validate`, `plan` y `run`.
- `launcher/compose.ts` es la raíz de composición: toma el bloqueo exclusivo de GPU, escribe el manifiesto de corrida, abre journal, ledger, evidencia y perfiles bajo la raíz del evaluador, prepara el repositorio de candidatos bajo la del proponente, ejecuta el algoritmo 1 con `CampaignEvaluator` sobre el evaluador SDK y escribe eventos e informe.
- Pruebas (`test/launcher/launcher.test.ts`): `alaira run` como proceso aparte, con el evaluador SDK real contra un runtime guionizado, compone la campaña y se detiene de forma segura por costo incompleto (`cost_unavailable`, tarea H2.4); con un evaluador doble medido (que pasa el contrato de `TaskEvaluatorPort`) promueve el candidato que corrige y rechaza el otro; se niega a correr apagado o con la GPU ocupada.
- Pendiente: (1) campaña con modelo real, que depende de H2.4 (costo completo) y H2.5 (cómo llega el perfil al runtime: hoy viaja como archivo `alaira-profile-v0` en la ranura de patch, que un DSH real rechaza); (2) que el producto respete el bloqueo de GPU; (3) que el plugin invoque al lanzador en lugar de `host-start.ts`.

Se considera cumplida cuando una campaña con dobles de prueba y otra con modelo real corren desde el lanzador sin que intervenga el proceso del producto.
