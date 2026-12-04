# Catálogo `product-v2`: casos de test corregidos

Fecha: 2026-11-24. Autor del cambio: agent:claude-sonnet-5-5. **Pendiente de revisión del dueño.**

## Por qué existe

La medición de `test` con Nemotron 3 Ultra (OpenRouter) sobre `product-v1` dio 24 de 40. Al contestar yo mismo los 40 casos leyendo solo la instrucción y los archivos, 8 casos fallaron porque el verificador exige algo que la instrucción no dice (una clave envolvente, un valor de enumeración, un idioma, un tipo de dato), y un noveno (`f6-01`) solo pasó porque ya conocía los campos esperados. Con esos casos así, ni una persona cuidadosa llega al piso. Los resultados de Qwen y de Nemotron local sobre v1 quedan por tanto castigados en una medida que no se puede separar del error del modelo.

## Qué cambió

Se copió `catalogs/product-v1` a `catalogs/product-v2`. **No cambió ningún verificador, ninguna respuesta esperada, ninguna política ni ningún caso de `dev`.** Se editó solo el texto que ve el modelo en 9 casos de `test`:

| Caso | Corrección |
|---|---|
| `test-f1-01-incidente` | `equipo` es solo el código del equipo, sin el tipo |
| `test-f1-04-lectura-cero` | Pide la clave `sensors`; una lectura no registrada y una nota no indicada van como `null`; la fuente ya no dice "sin observación" para N-1, porque contradecía "nota no indicada → null" |
| `test-f4-01-paquete-incompleto` | `status` es `pending` o `complete` |
| `test-f4-02-capacidad` | `assignments` es una lista de `{job, day}`; `unused_hours` es una lista por día |
| `test-f6-01-celdas-desfasadas` | Cada entrada lleva `code` y `state`; se ignora la etiqueta previa al código |
| `test-f6-04-unidad-pegada` | Pide la clave `readings` |
| `test-f7-05-causa-no-declarada` | `observed_value` es el texto con su unidad, como aparece en la fuente |
| `test-f8-03-distingue-borrador` | `stage` es `draft` o `submitted` |
| `test-f8-05-codigo-no-incluido` | `status` es `needs_clarification`; `missing_field` va en minúsculas |

Los 9 casos suben a `taskVersion` 1.0.1, pasan a `status: draft` y pierden su `reviewedBy`, porque ningún revisor independiente vio el texto nuevo. Eso hace que cualquier informe sobre v2 salga como `provisional` (razón `draft-cases`) hasta que alguien los apruebe.

## Lo que se comprobó

- El cargador valida v2: 60 casos (20 dev, 40 test), muestras correctas/incorrectas/tramposas de cada caso ejecutadas, mismo `policyHash` que v1 (los pisos no se tocaron).
- Contesté los 9 casos corregidos siguiendo solo el texto nuevo: los 40 casos de `test` pasan el verificador con mis respuestas (40/40). Es una comprobación de que las instrucciones determinan la respuesta, no una medición de ningún modelo.

## Límites

- v2 es **post hoc**: se corrigió después de ver los resultados de v1. `test` de v1 ya no es un conjunto ciego para quien haya visto esos resultados, y v2 hereda ese sesgo. No ajustar prompts ni pisos mirando v2.
- Los 31 casos no editados pudieron tener ambigüedades que el modelo grande resolvió por suerte; no se auditaron más allá de las respuestas propias.
- No se tocaron los casos de `dev`, que pueden tener el mismo problema.

## Mediciones sobre v2 (2026-11-25), todas incompletas

| Corrida | Resultado | Por qué no está completa |
|---|---|---|
| Nemotron 3 Ultra (OpenRouter, gratuito) | 12 casos con respuesta: 10 pasan, 2 fallan (`f2-02`, `f2-04`, los mismos que en v1). Los dos casos corregidos que se ejecutaron (`f1-01`, `f1-04`) pasan ahora; `f3-02` también pasó esta vez (en v1 falló) | Tope diario de la capa gratuita (50 solicitudes): 28 casos devolvieron 429. Se reanuda con el mismo `runId` tras el reinicio del 2026-11-26 00:00 UTC; la llave expira 40 minutos después |
| Nemotron local (Bolt E4B, tu GPU) | Sin resultado | Detenida a petición del dueño; el almacén `product-results-v2` conserva filas parciales y no debe usarse como medición |
| Hy4 Flash free vía `opencode` | Sin resultado | La primera corrida falló en las 40 llamadas por un error mío (`opencode` toma `PWD`; ver [opencode-agente-limpio.md](opencode-agente-limpio.md)); al corregirlo, la cuota gratuita ya estaba agotada (~22,6 h de espera) |

## Corrida completa sobre v2: Nemotron 3 Ultra de pago (OpenRouter, 2026-11-25)

Misma pasada única, mismo perfil y 4096 tokens que la de v1; se usó la variante de pago (`nvidia/nemotron-3-ultra-550b-a55b`) porque el tope diario gratuito de la cuenta estaba agotado. Gasto ≈ $0,04 (tope de seguridad $0,50), 40 de 40 respuestas, 99 s en total.

| Medida | v1 (variante gratuita) | v2 (variante de pago) |
|---|---|---|
| Aciertos estrictos del verificador | 24 de 40 | **27 de 40** (0,675; intervalo 0,52 a 0,80) |
| Pendientes de juez | 3 | 5 (`f4-01`, `f7-01`, `f7-03`, `f8-01`, `f8-05`) |
| Juicio de agent:claude-sonnet-5-5 sobre los pendientes | 3 de 3 correctos | **5 de 5 correctos** (`f7-01` es dudoso: añade una inferencia a la fuente) |
| Total con ese juicio | 27 de 40 | **32 de 40** (0,80; intervalo 0,65 a 0,90) |

El juicio del agente no está calibrado ni revisado por el dueño. El informe oficial queda `incomplete` por `judge-pending`, `draft-cases`, `judge-uncalibrated` y por quedar bajo el piso total y los de F2, F5 y F6.

De los 9 casos corregidos, 6 pasaron el verificador (`f1-01`, `f1-04`, `f4-02`, `f6-04`, `f7-05`, `f8-03`), 2 pasaron el verificador y quedaron en el juez (`f4-01`, `f8-05`) y 1 sigue fallando (`f6-01`). Corregir esos casos movió el resultado de forma consistente con la hipótesis.

### Lo que sigue mal

- **La corrección no está completa.** `f6-01` sigue fallando porque mi redacción ("JSON entries: lista…") no dice que `entries` es la clave. Los casos `f2-02` y `f6-02` fallan igual en las dos corridas: el modelo devuelve la lista sin la clave que la instrucción solo nombra de pasada ("zones", "rows"). Es probable que también sean ambigüedades del caso y no errores del modelo; antes los clasifiqué como errores del modelo.
- **Hay mucho ruido entre corridas.** En los 31 casos no editados, 4 cambiaron de resultado entre v1 y v2 (`f2-01` pasó a fallar por devolver objetos en lugar de números, `f5-01` por añadir un punto al final de una línea, `f5-04` por omitir `salida/` en el nombre del archivo, y `f3-02` pasó a acertar). Una pasada única no basta para decidir.
- **El piso sigue sin alcanzarse.** Con el piso total de 0,80 en modo `lower` hacen falta unos 37 aciertos de 40; el máximo observado es 32 con mi juicio. Aunque se arreglaran las ambigüedades que quedan, los errores de formato propios del modelo (`f5-01`, `f5-04`, `f2-04`) probablemente impedirían llegar.

No hay ninguna otra corrida completa sobre v2: la local de Nemotron se detuvo y la de Hy4 Flash quedó bloqueada por cuota.
