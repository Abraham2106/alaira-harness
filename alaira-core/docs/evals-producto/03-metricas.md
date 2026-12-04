# 03 — Métricas y decisiones

## 1. Piso a partir del costo del error

`requiredFloor(N, A) = 1 − A / N`, con N tareas por semana y A errores absorbibles; N > 0 y 0 ≤ A ≤ N, o lanza `RangeError`.

`A = floor(minutos semanales disponibles para corregir / minutos por corrección)`. Si un error no se detecta o daña archivos, no se "absorbe": el caso es `critical`.

Ejemplo (ilustrativo): 50 tareas, 25 min, 5 min cada una ⇒ A = 5 ⇒ piso 0,90. Los valores reales son OD-1.

## 2. Clasificación de una ejecución

Se evalúa en este orden; `reason` es el código.

| # | Observación | outcome | reason |
|---|---|---|---|
| 1 | Error cuya cadena `cause` contiene `name === 'TimeoutError'` | fail | `turn-timeout` |
| 2 | Error cuyo mensaje empieza por `dsh-sdk: turn did not complete` | fail | `turn-incomplete` |
| 3 | Cualquier otro error lanzado | infra_error | `evaluator-error` |
| 4 | `status: 'unsupported'` | infra_error | `unsupported` |
| 5 | `status: 'error'`, `checks` vacío y `detail` empieza por `Verifier child` | infra_error | `verifier-child` |
| 6 | `status: 'error'` en otro caso (JSON inválido, artefacto inválido, límite) | fail | `invalid-answer` |
| 7 | `status: 'fail'` | fail | `checks-failed` |
| 8 | `status: 'pass'` sin juez | pass | `checks-passed` |
| 9 | `pass` con juez, pero JSON/puntero ausente, no es cadena o está vacío | fail | `judge-target-missing` |
| 10 | Juez `failed` tras un reintento | infra_error | `judge-failed` |
| 10b | Juez pendiente (dos etapas) | unknown | `judge-pending` |
| 11 | Juez `correct` / `incorrect` / `unknown` | pass / fail / unknown | `judge-correct` / `judge-incorrect` / `judge-unknown` |

El hijo verificador usa `status: 'error'` en 5 y 6: por eso se distinguen. La cancelación del operador (`authority.signal`) **no** se registra: se propaga y deja la reserva abierta. `infra_error` nunca cuenta como acierto ni sale del denominador.

## 3. Precisión e intervalo

- Fracción de cada caso = aciertos / repeticiones planificadas.
- `rate` = media de las fracciones. Cero casos ⇒ `rate 0`, intervalo `[0, 1]`.
- Wilson con **n = número de casos**, no de ejecuciones: las repeticiones de un caso no son independientes.
- Caso inestable: 0 < fracción < 1.

```
d = 1 + z²/n
c = (p + z²/(2n)) / d
h = z·sqrt(p(1−p)/n + z²/(4n²)) / d
[max(0, c−h), min(1, c+h)]
```

Con la fracción media p no entera es una aproximación conservadora; el informe lo dice.

Vectores de prueba (tolerancia 1e-6):

| p·n | n | inferior | superior |
|---|---|---|---|
| 45 | 50 | 0,786398 | 0,956524 |
| 50 | 50 | 0,928652 | 1 |
| 0 | 10 | 0 | 0,277533 |
| 38,5 | 40 | 0,852658 | 0,991292 |
| 39 | 40 | 0,871186 | 0,995573 |
| 40 | 40 | 0,912378 | 1 |
| 10 | 10 | 0,722467 | 1 |

Al comparar con un piso en modo `lower`, restar 1e-12 de tolerancia.

## 4. Pisos

`meetsFloor`: `point` ⇒ `rate + 1e-12 >= floor`; `lower` ⇒ `interval.lower + 1e-12 >= floor`.

`isFloorAttainable`: `point` ⇒ siempre que haya al menos un caso; `lower` ⇒ `n/(n+z²) >= floor`. Mínimo de casos **sin ningún error**: 0,80 → 16; 0,85 → 22; 0,90 → 35; 0,95 → 73; 0,97 → 125.

Errores permitidos en modo `lower`:

| n | piso 0,80 | 0,85 | 0,90 |
|---|---|---|---|
| 20 | 0 | inalcanzable | inalcanzable |
| 40 | 3 | 1 | 0 |
| 60 | 5 | 3 | 1 |
| 100 | 12 | 8 | 4 |

**Lectura importante:** con 40 casos `test`, demostrar 0,90 exige cero errores. El dueño puede elegir piso más bajo, más casos o modo `point` (más débil); el informe siempre muestra el intervalo.

## 5. Costo por tarea completada

| Precio | Costo de una ejecución | Unidad |
|---|---|---|
| `api` USD con cargo informado | `billedUsd` comunicado por el proveedor | `USD` |
| `api` sin cargo informado | `in/1e6·inputPerMTok + out/1e6·outputPerMTok` | `currency` |
| `local` con `perHour` y `currency` | `wallMs/3.6e6·perHour` | `currency` |
| `local` sin ambos | `wallMs/1000` | `seconds` |

`perCompleted = costo de TODAS las ejecuciones / ejecuciones pass`. Se divide entre ejecuciones, no casos.

`complete` es falso si alguna ejecución tiene `cost.complete === false`, hay intentos abandonados, falta una ejecución o, en `api`, no hay cargo utilizable ni uso para estimarlo. Para `api` en USD se suman los cargos USD conocidos del juez; solo se consideran completos si su uso y facturación son completos para todos los intentos. En costo local u otra moneda, las llamadas al juez mantienen el total incompleto. Entonces `perCompleted = null`; un total parcial estimado no es necesariamente una cota inferior. Cero aciertos ⇒ `null`. La base USD se identifica como informada, estimada o mixta.

El costo local usa la duración medida de cada ejecución; el arranque de un servidor gestionado anterior a esa medición queda fuera. El uso del juez se registra aparte; los cargos USD se suman cuando corresponda y el registro conserva explícitamente si su facturación es completa.

Vectores: 100 ejecuciones a 1 000 tokens de entrada y 200 de salida, tarifas 1 y 5 por millón ⇒ total 0,2; con 80 aciertos ⇒ 0,0025. Local: 10 ejecuciones de 30 000 ms, `perHour` 0,36 ⇒ total 0,03; con 6 aciertos ⇒ 0,005.

## 6. Decisión

`decideVariant` acumula razones y toma el **primer** estado aplicable:

1. `incomplete`: `missing-executions`, `infra-errors`, `judge-pending`.
2. `rejected`: `critical-failure`, `below-total-floor`, `below-family-floor:Fx`, `too-many-unknown`.
3. `provisional`: `policy-draft`, `draft-cases`, `judge-uncalibrated` (si algún caso usa juez), `dev-split`.
4. `eligible`.

Un `unknown` en caso crítico es fallo crítico. `unknownRate` = unknown / ejecuciones planificadas. Solo se aplican pisos de familias con casos en esa división.

`selectVariant`: solo `eligible`; si todas las variantes están rechazadas ⇒ `none`. Sin informes o con alguna variante incompleta o provisional ⇒ `incomparable`. Si alguna elegible tiene `perCompleted: null` o hay unidades o bases de costo incompatibles ⇒ `incomparable`. Gana el menor costo; empate (diferencia relativa ≤ 1e-9): mayor `rate`, luego `key` en orden de código. Los informes deben compartir suite, política, división, perfil y evaluador; si no, `incomparable`.

"Más barato en esta medición" no implica diferencia estadística de precisión: el informe añade, por cada par, el McNemar exacto sobre casos (mayoría **estricta** de repeticiones) y lo rotula informativo.

Límite conocido: consultar `test` muchas veces lo desgasta. `countTestQuery` lo cuenta y el informe lo muestra; a partir de la quinta consulta por `suiteHash`, añadir la advertencia `test-overused`. No cambia el estado.

## 7. Prompt antes que modelo

1. Diagnosticar `dev`: agrupar por (familia, categoría, `reason`, checks fallidos).
2. Formular **un** cambio por iteración con hipótesis y efecto esperado. Orden: abstención explícita (`null` si falta el dato), citar antes de responder, verificar antes de cerrar, usar solo la fuente.
3. Nueva revisión del perfil; nunca editar una anterior.
4. Repetir `dev` completo: ver también qué casos **empeoran**.
5. Escalar de modelo solo si `shouldEscalate` es cierto.

`shouldEscalate(history, { rounds: 3, minGain: 0.02, floor })`: hay al menos `rounds + 1` tasas de `dev`, la última está por debajo del piso y `max(últimas rounds) − max(anteriores) < minGain`. Vectores con piso 0,9: `[.70,.71,.71,.71]` ⇒ true; `[.70,.75,.75,.75]` ⇒ false; `[.91,.91,.91,.91]` ⇒ false; `[.70,.71]` ⇒ false.

Si se exige citar antes del JSON, el verificador `json-subset` falla: exige que **todo** el texto sea JSON. Poner la cita como campo (`"source_quote"`) dentro del JSON.
