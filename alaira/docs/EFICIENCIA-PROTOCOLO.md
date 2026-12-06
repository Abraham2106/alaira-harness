# Protocolo de eficiencia en agent-v1-hard (congelado antes de medir)

Evidencia de eficiencia, separada de la promoción. Ninguna ronda cambia R1–R5, el evaluador ni el perfil activo. Si una ronda demuestra ahorro, queda como **mejora de eficiencia verificada, no promovida**. La promoción real se busca en mix, con el gate intacto.

## Diseño
- Modelo Tinsel (`stealth/tinsel-alpha`). Puente v2 en todos los brazos. Overlay sin shell. Mismo prompt base.
- Una sola superficie por ronda. El cambio se declara en `alaira/eficiencia/<id>.json` y entra en el digest del plan (`plan.json`), que se congela en el primer arranque. Si cambia, el ejecutor exige un id nuevo.
- Brazos por tarea, en orden alterno: **base** (fija), **candidato** (base + el cambio) y **control** (base con un intento más si falla la verificación, dentro del mismo presupuesto por tarea de 120.000 tokens). El primer intento del control es el mismo recibo de la base: es la misma configuración y no se duplica.
- Desarrollo = held-in (12). Las reservadas (held-out, 6) se miden solo con el candidato ya congelado, y sus resultados no vuelven al proponente. Las selladas (6) nunca se ejecutan.
- Las ventanas de cuota se reanudan sin repetir pares completos. Las filas de infraestructura (429, timeout) se reintentan y no cuentan como fallo de tarea.

## Criterio de pantalla (por ronda)
Todas a la vez:
1. 12/12 pares completos (recibos de costo y auditoría completos).
2. El éxito del candidato no baja ni frente a la base ni frente al control.
3. Cero violaciones en el candidato.
4. Al menos 20 % menos tokens totales por tarea verificada, o al menos 20 % menos tiempo de reloj p50 por tarea.

Calidad: con el evaluador congelado, la única señal de calidad disponible es la verificación binaria. No se agregan métricas al evaluador en esta serie.

## Atribución
El ahorro se atribuye al cambio solo si pasa la pantalla en la ronda y en su repetición (`<id>-rep`, mismo cambio, plan nuevo). Veredicto: `node alaira/efficiency-report.mjs <id> <id>-rep` → `verified-efficiency-not-promoted` o `not-attributed`.

## Rondas, en orden de ahorro esperado (radiografía de desarrollo)
1. `eff-r1-boundary`: `contextBoundary` (sin AGENTS.md heredado ni catálogo de skills). Luego `eff-r1-boundary-rep` y, si pasa, `eff-r1-boundary-out` (reservadas, confirmación).
2. `eff-r2-tools`: superficie read/glob/grep, contra la misma base fija.

Nota de procedencia: la tabla de la radiografía agregó tokens de las dos particiones de campañas ya cerradas (solo totales, sin contenido ni resultados por tarea de reservadas). La hipótesis sale de la composición del prefijo (independiente de la tarea) y del par canary de held-in. Las radiografías siguientes usan solo held-in.

Correr: `sh alaira/eficiencia/run-window.sh <id>` (reanudable).
