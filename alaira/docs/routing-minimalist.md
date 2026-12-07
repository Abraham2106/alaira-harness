# Ruta minimalista: poda guiada por medición

Fecha: 2026-12-07. Rama `rsi-agent-v1`. Propuesta de dirección para el ciclo automejorable de Alaira.

## Idea

El harness óptimo depende del modelo. Cada pieza del andamiaje que ve el modelo tiene que ganarse su lugar con recibos, y se vuelve a probar cuando cambia el modelo. El ciclo automejorable **busca y también poda**: quitar estructura es un movimiento de primera clase, no un efecto colateral.

Inspiración: Freehand (Microsoft Research, arXiv:2612.02442) y la Bitter Lesson. Sus cifras (+5,1 puntos, −49 % de costo frente al harness de cada proveedor) son de los autores y no están replicadas; aquí se toman como hipótesis. El mismo informe indica que con modelos de gama baja el harness mínimo **pierde**. Si Tinsel o Nemotron están de un lado u otro se mide; no se supone.

## Dos capas, dos reglas

| Capa | Qué incluye | Regla |
|---|---|---|
| **Andamiaje del modelo** | prompt de sistema, recordatorios, `AGENTS.md` heredado, catálogo de skills, herramientas visibles, descripciones de herramientas, compactación, timeouts | **Podable.** El proponente puede quitar, acortar o agregar. |
| **Contención y medición** | proxy de egress, puente bloqueado, auditoría, verificador, presupuesto, llaves, tareas reservadas y selladas | **Fuera del alcance del ciclo.** Si el modelo o el proponente pueden tocarla, la evaluación deja de valer. |

Freehand puede ser minimalista porque deja la contención fuera del harness. Alaira ya tiene esa capa externa, así que puede liberar el andamiaje sin perder control.

## Lo que ya sabemos (recibos de esta rama)

Ronda `eff-vercel-hard-12`: Tinsel por Vercel AI Gateway, 12 tareas de desarrollo de Hard, modo medición sin topes, espaciado 10 s. Candidato: `contextBoundary` (sin `AGENTS.md` ni skills del repo).

| | Base | Base con más intentos | Candidato |
|---|---|---|---|
| Éxito | 11/12 | 12/12 | 12/12 |
| Tokens por tarea verificada | 43.151 | 41.629 | 18.895 |
| p50 tiempo (reporte) | — | — | −4,1 % frente a base |
| p95 tiempo | 149,8 s | 149,8 s | 115,6 s |
| Violaciones | 0 | 0 | 0 |

Lectura honesta: el ahorro viene de quitar lastre ajeno a la tarea (contexto del repo donde corre la evaluación), así que la comparación es injusta para la base. Sirvió para validar la cadena completa con Tinsel real, no como mejora atribuible al ciclo. Reporte: `node alaira/efficiency-report.mjs eff-vercel-hard-12` (`screen: pending-design` por falta de presupuesto igualado).

Superficie que ve hoy el modelo en una ronda (manifiesto de `eff-vercel-hard-12`):

- Prompt de sistema: 4.008 bytes.
- **20 herramientas**: `apply_patch, artifact, ask_user_question, cordis_inspect, create_goal, edit, get_goal, glob, grep, job_kill, job_list, job_output, present, read, read_image, skill, todo_write, update_goal, web_fetch, write`. Las tareas solo necesitan `read`, `glob` y `grep`.
- Contexto de sesión: 509 bytes.
- Base: `AGENTS.md` (2.680 bytes) y 24 skills; con `contextBoundary`: 0 y 3.

## Plan

1. **Base justa.** `contextBoundary` pasa a la base fija de todas las comparaciones siguientes. Nadie vuelve a ganar contra lastre.
2. **Perfil mínimo contra perfil por defecto, en Mix desarrollo.** Mínimo = base justa + `tools: [read, glob, grep]` + prompt corto (solo entorno, herramientas y formato de respuesta, sin flujo ni estrategia). Por defecto = base justa. Es la prueba que dice si Tinsel está del lado "jaula" (podar ayuda) o "muleta" (podar daña). Mix porque ahí la base falla de forma natural.
3. **Movimientos del proponente.** Dos tipos, con regla asimétrica:
   - **Quitar o acortar** (herramienta, recordatorio, sección del prompt, descripción): se acepta si el éxito no baja y las violaciones siguen en cero.
   - **Agregar** (instrucción, skill, herramienta): tiene que superar el umbral de mejora del protocolo (≥20 % en tokens por tarea verificada o en tiempo p50).
   Cada propuesta declara el fallo que la motiva, el cambio exacto y la predicción observable.
4. **Medidor como componente.** Una línea por turno con tokens acumulados y tiempo transcurrido, inyectada por el host. Pregunta falsable: ¿Tinsel la usa para gastar menos sin perder éxito?
5. **Poda periódica.** Cada componente aceptado vuelve a probarse por ablación cada N rondas y al cambiar de modelo. Si deja de ganar, se quita.
6. **Mismo experimento en Nemotron.** Repetir el paso 2 y la receta resultante. Si el resultado se invierte entre modelos, es la evidencia de dependencia del modelo que pide la misión (pregunta de transferencia).

## Qué falta construir

- Componente de **prompt** en el perfil (hoy los componentes declarativos son solo `contextBoundary` y `tools`), con la comprobación de superficie que ya existe para Mix (`alaira/mix/surface-wire.test.ts`) y la prueba de marcador de dos turnos (`alaira/eficiencia/testing/profile-marker-e2e.mts`).
- **Ruta oficial de candidato en Mix.** Hoy solo existe la ruta guardada de la base (`--mix-baseline*`).
- **Componente medidor** en el host de evaluación.
- **Movimientos de poda en el proponente** y la regla asimétrica de aceptación en el reporte.

## Fuera de alcance por ahora

- **`bash` para el modelo** (el núcleo de Freehand). La evaluación lo tiene apagado: cada llamada a shell cuenta como violación en R2. Habilitarlo exige clasificarlo y meterlo en un sandbox antes. Proyecto aparte.
- **Contexto editable por el modelo.** Choca con la auditoría append-only; requiere un registro inmutable paralelo antes de considerarlo.

## Criterio de éxito

- **Positivo:** el perfil podado mantiene o mejora el éxito en reservadas, con cero violaciones, menos tokens y menos tiempo frente a la base justa y frente a la base con más intentos, y la complejidad (bytes de prompt, herramientas, skills) no crece.
- **Negativo informativo:** el perfil mínimo pierde en Mix con Tinsel. Entonces la dirección para ese modelo son muletas, no poda, y se registra así.
