# D5 — Capas internas explícitas en el núcleo

Fecha: 2026-11-16. Adoptada por el usuario a partir de la propuesta P2 de [docs/proyecto/02-arquitectura.md](../../docs/proyecto/02-arquitectura.md) §9.

## Contexto

`alaira-core` cumple la regla de dependencias hacia fuera: `scripts/check-imports.mjs` verifica que solo importa módulos `node:` y archivos relativos. Hacia dentro no hay regla. `src/tasks/` mezcla manifiestos y particiones (lógica pura) con Docker, SQLite y Git. El bucle recibe clases concretas de persistencia. Nada impide que la regla de aceptación acabe importando SQLite.

## Alternativas

1. **Organizar solo por módulo funcional.** Es lo actual; la mezcla de capas no se detecta.
2. **Capas explícitas verificadas por herramienta.** Dominio, aplicación, puertos y adaptadores, con un mapa declarado y un verificador. Adoptada.
3. **Reescribir el núcleo con la estructura nueva.** Descartada: el código funciona y tiene pruebas; una reescritura introduce riesgo sin necesidad.

## Decisión

Cada módulo del núcleo pertenece a una capa, declarada en un archivo `architecture.json`:

- **Dominio**: funciones puras sobre datos. No importa E/S, procesos, red, reloj ni adaptadores.
- **Aplicación**: orquesta el dominio; conoce el exterior solo por puertos.
- **Puertos**: interfaces.
- **Adaptadores**: implementan puertos; únicos que tocan SQLite, Git, Docker, procesos o red.

Un verificador, extensión de `check-imports.mjs`, comprueba el mapa y la ausencia de ciclos. Arranca en modo informe, congela las violaciones existentes como excepciones fechadas y desde ese momento falla ante violaciones nuevas.

La migración sigue los nueve pasos de [03-principios-de-diseno.md](../../docs/proyecto/03-principios-de-diseno.md) §6, uno por cambio, con las pruebas en verde antes y después y sin mezclar funcionalidad nueva.

## Consecuencias

- Se extraen interfaces `LedgerStore`, `JournalStore`, `ProfileStore` y `EvidenceStore`, y se inyectan `Clock` e `IdSource`.
- `loop.ts` y `campaign-evaluator.ts` se dividen por motivo de cambio.
- Los adaptadores salen de `tasks/` y `proposer/`; cambian rutas de import.
- Cada puerto tiene una suite de contrato que toda implementación debe pasar.
- Las declaraciones de tipos versionadas en `types/` deben sincronizarse en cada paso.
- La migración se pausa al empezar H5: el evaluador y la compuerta no cambian durante el experimento.

## Tareas afectadas

Etapa E6 de [06-plan-de-etapas.md](../../docs/proyecto/06-plan-de-etapas.md); brechas B3, B4 y B12; deudas D2, D3, D4 y D10.

## Evidencia

**Estado: Cumplida (2026-11-16, alaira-core b849d58, dae3e8a, 0d31637; DSH 52fcb90fda).**

- Verificador de capas sin excepciones: `check-architecture: 105 file(s), 0 frozen exception(s)`. Nueva regla `ambient-time`: fuera de adaptadores no se lee el reloj ni el azar.
- Puertos: `JournalStore`, `LedgerStore`, `ProfileStore`, `ActiveProfilePointer`, `EvidenceStore`, `SealedBudgetStore`, `Clock`, `IdSource`; el bucle, la compuerta y el evaluador dependen de ellos. `loop.ts` separado en `campaign.ts` (aplicación) y la vinculación de adaptadores; el evaluador sellado en servicio y adaptador SQLite; identidad de modelo y admisión pura extraídas.
- Suites de contrato en `test/contracts/` para cada puerto, contra todas las implementaciones aprobadas (SQLite/archivos y dobles en memoria), más `TaskEvaluatorPort` (evaluador SDK y doble) y `EvaluationWorkspaceSession` (nativa y Docker, verificada con la imagen fijada). La suite encontró y corrigió un uso de tokens inventado en el evaluador SDK.
- La suite del núcleo no perdió casos (de 192 a 238 aprobadas, 0 fallos); en DSH, 356 pruebas aprobadas y tipos limpios en seis paquetes. Queda abierto (no exigido por el criterio): `docker-evaluator.ts`, de otra sesión, repite el uso de tokens inventado.

Se considera cumplida cuando el verificador de capas pasa sin excepciones, cada puerto tiene su suite de contrato con todas las implementaciones aprobadas, y la suite del núcleo no ha perdido casos.
