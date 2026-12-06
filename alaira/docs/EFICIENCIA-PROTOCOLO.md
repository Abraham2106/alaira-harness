# Protocolo de eficiencia en agent-v1-hard (congelado antes de medir)

Evidencia de eficiencia, separada de la promoción. Ninguna ronda cambia R1–R5, el evaluador ni el perfil activo. Si una ronda demuestra ahorro, queda como **mejora de eficiencia verificada, no promovida**. La promoción real se busca en mix, con el gate intacto.

## Diseño
- **Qué cambia en eff-r1**: solo el contexto heredado del workspace, es decir, `agent-instructions` (AGENTS.md) y `skill-filesystem` (skills del repo en disco). La lista de herramientas, la herramienta `skill`, las skills que trae DSH, el prompt de sistema, el modelo, el tope de salida, el presupuesto y la revisión del puente son idénticos en ambos brazos. El recorte de herramientas es otra ronda (`eff-r2-tools`), que no está programada.
- **Preflight obligatorio** en cada arranque, antes de cualquier solicitud real: los dos brazos corren la primera tarea contra un mock interno en loopback. El arranque se niega si no son idénticos byte a byte las herramientas, el modelo, el tope de salida y el prompt de sistema; si el candidato conserva contexto heredado; si algún cuerpo de solicitud contiene una llave, `.env.local` o el usuario del sistema; o si aparece una tarea fuera de la partición. El resultado queda en `preflight.json`, ligado al digest del plan.
- **Hogar neutro** en ambos brazos: el proceso evaluado recibe un `USERPROFILE` vacío. Sin esto, la base enviaba al proveedor las 43 skills personales de `~/.agents/skills` del operador. Las campañas históricas, mix-r1 incluida, las enviaron. Es una corrección de infraestructura, no parte del candidato.
- **Proveedor**: solo la llave configurada (`OPENROUTER_API_KEY`), sin rotación. Un 429 (código `RATE_LIMIT` del observador, sin contenido) deja una fila de checkpoint y detiene el proceso (exit 75). Tres fallos de infraestructura seguidos también lo detienen. `alaira/eficiencia/schedule.sh <id>` espera el reinicio de las 00:01 UTC, corre, reintenta una vez a los 15 minutos y, si sigue pausado, espera al siguiente reinicio. Nunca repite pares completos.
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
La ronda no se da por ganada hasta cumplir tres condiciones: 12/12 pares en held-in, la misma pantalla aprobada en la repetición, y la confirmación en reservadas (held-out) con el candidato byte-idéntico. Veredicto: `node alaira/efficiency-report.mjs eff-r1-boundary eff-r1-boundary-rep eff-r1-boundary-out` → `verified-efficiency-not-promoted`, `not-attributed`, `pending-coverage` o `pending-design`. Los resultados de reservadas no vuelven al proponente: no hay proponente automático en esta serie y la receta no se alimenta de held-out.

## Reporte (tres secciones separadas)
1. **Bytes del request con mock** (`preflight.json`): composición y checks de equivalencia.
2. **Tokens y tiempo reales con Tinsel**: por brazo (base, control, candidato), tokens por tarea verificada (entrada, salida y total), llamadas, llamadas a herramientas fallidas, tiempo p50 y p95, éxito y violaciones. Calidad: solo la verificación binaria (evaluador sin cambios). Si la cuota corta, se reporta la cobertura parcial y se reanuda.
3. **Decisión oficial R1–R5**: no aplica; una ronda de eficiencia no es una decisión de gate.

## Rondas, en orden de ahorro esperado (radiografía de desarrollo)
1. `eff-r1-boundary`: `contextBoundary` (sin AGENTS.md heredado ni skills del repo en disco; herramientas intactas). Luego `eff-r1-boundary-rep` y, si pasa, `eff-r1-boundary-out` (reservadas, confirmación).
2. `eff-r2-tools`: superficie read/glob/grep, contra la misma base fija.

Nota de procedencia: la tabla de la radiografía agregó tokens de las dos particiones de campañas ya cerradas (solo totales, sin contenido ni resultados por tarea de reservadas). La hipótesis sale de la composición del prefijo (independiente de la tarea) y del par canary de held-in. Las radiografías siguientes usan solo held-in.

Correr: `sh alaira/eficiencia/schedule.sh <id>` (reanudable entre ventanas), o una sola ventana: `sh alaira/eficiencia/run-window.sh <id>`.
