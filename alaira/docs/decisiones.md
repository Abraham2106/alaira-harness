# Registro de Decisiones

Una línea por decisión. Sin ADRs largos.

| Fecha | Decisión | Motivo |
|---|---|---|
| 2026-11-15 | Núcleo `alaira-core` independiente sin imports de `@deepseek-ai/*` ni npm | Separar ciclo RSI y compuerta del fork de DeepSeek Harness |
| 2026-11-16 | Compuerta `R1–R5` congelada como objetos en `alaira-core/src/gate/rules.ts` | Mantener ablaciones derivables y reglas fuera de superficie editable |
| 2026-11-16 | Deshabilitar delegación de subagentes por overlay en `dsh --profile sdk` (H2.4) | Evitar costos ocultos de subagentes para cumplir `R3` |
| 2026-11-27 | Clean slate documental en `main` (`AGENTS.md` único + protocolo anti-ofuscación) | Eliminar candados dispersos contra GPU/modelo local y frenar reporte de mocks como avance real |
| 2026-11-27 | Modelo local real primero (`ROADMAP.md` paso 1) antes de más arquitectura o limpieza de fork | Romper el patrón de 0 corridas reales de inferencia local |
| 2026-11-27 | Ciclo automejorable con modelos externos (OpenRouter) en lugar de locales; paso 1 en pausa | El usuario desea ver el ciclo automejorable en pruebas y mejoras de código con modelos externos y no modelos locales |
| 2026-12-03 | Reglas verificables pasan a hooks, chequeos y `verify.mjs`; se borra la prosa que repetía código | Menos texto para agentes, reglas que se cumplen solas |
| 2026-12-03 | Volver a la ruta principal: ciclo de automejora sobre agentes que corren en DSH (`docs/PLAN.md`) | El trabajo se había desviado a evaluación de productos y prompts sin DSH |
