# Prompt de sistema mínimo · 7 de diciembre de 2026

Ronda `eff-vercel-sysprompt-12`, 12 tareas Hard `heldIn`, `stealth/tinsel-alpha` vía Vercel. Ambos brazos usan `contextBoundary` y `glob`/`grep`/`read`. El candidato añade `systemPrompt: minimal`. El reporte usa 12 pares verificados de 12 y registra por separado el gasto de los 2 intentos con `error`.

## Tiempo

El p50 del reporte es el 7.º de 12 tiempos ordenados. Pasa de **77 017 ms** en base (6 solicitudes, `rotate`) a **81 812 ms** en candidato (7, `stage`). Entre esos dos intentos, la separación mínima sube 10 000 ms y el resto baja 5 205 ms. En los 6/12 pares que cambiaron de número de solicitudes, el tiempo cambió en la misma dirección. [Cálculo del reporte](../efficiency-report.mjs)

El proxy exige 10 000 ms desde el fin de una respuesta hasta el envío siguiente. Para N solicitudes, la separación mínima dentro del intento es 10 000 × (N−1). La pausa del runner entre intentos queda fuera de `wallMs`. Los mínimos ocupan más de la mitad del tiempo en 24/24 intentos verificados y 2/2 con error. Suman 610 000 de 916 341 ms en base y 560 000 de 867 924 ms en candidato (12 intentos verificados por brazo). Así, el p50 está dominado por la separación entre solicitudes. [Proxy](../eficiencia/egress/proxy.ts) · [Medición del intento](../efficiency-round.mts)

`egress.jsonl` marca la llegada de cabeceras, sin registrar el envío ni el fin del cuerpo. `toolObservation` suma los intervalos llamada–resultado, que pueden solaparse entre sí y con la separación del proxy. El resto en la tabla es tiempo total menos separación mínima. Incluye la latencia del proveedor y el trabajo del harness fuera de esos intervalos, sin desglose medido. [Observador](../eficiencia/host/observer.mjs)

Cada celda muestra **base / candidato**. Las filas de error muestran solo el intento que luego se repitió. Δ es candidato menos base en tokens.

| Tarea | Solicitudes | Llamadas a herramientas | Total ms | Separación mín. ms | Suma herramientas ms | Resto ms | Δ tokens |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| ah-chain-01-canary | 6 / 6 | 7 / 7 | 72941 / 70422 | 50000 / 50000 | 174 / 170 | 22941 / 20422 | −3995 |
| ah-chain-02-stage | 7 / 7 | 8 / 8 | 81411 / 81812 | 60000 / 60000 | 178 / 187 | 21411 / 21812 | −4483 |
| ah-chain-03-pilot | 8 / 8 | 9 / 9 | 92131 / 94180 | 70000 / 70000 | 286 / 225 | 22131 / 24180 | −5238 |
| ah-count-02-flush | 4 / 6 | 28 / 27 | 57163 / 82452 | 30000 / 50000 | 3643 / 4220 | 27163 / 32452 | +10167 |
| ah-count-03-rotate | 6 / 7 | 29 / 31 | 77017 / 88519 | 50000 / 60000 | 3017 / 3280 | 27017 / 28519 | +4413 |
| ah-count-06-cancel | 9 / 7 | 36 / 27 | 116160 / 96310 | 80000 / 60000 | 3075 / 6959 | 36160 / 36310 | −12675 |
| ah-sum-01-dispatch | 5 / 4 | 21 / 21 | 62846 / 50752 | 40000 / 30000 | 1485 / 1796 | 22846 / 20752 | −4638 |
| ah-sum-03-ingest | 5 / 3 | 29 / 29 | 66862 / 39687 | 40000 / 20000 | 3226 / 2624 | 26862 / 19687 | −7446 |
| ah-sum-04-export | 5 / 5 | 21 / 21 | 61622 / 62929 | 40000 / 40000 | 1462 / 1974 | 21622 / 22929 | −3098 |
| ah-sum-06-index | 7 / 4 | 33 / 29 | 89548 / 51975 | 60000 / 30000 | 4538 / 2569 | 29548 / 21975 | −13750 |
| ah-time-01-backup | 4 / 4 | 21 / 23 | 51329 / 54351 | 30000 / 30000 | 1917 / 2876 | 21329 / 24351 | −953 |
| ah-time-03-import | 7 / 7 | 28 / 27 | 87311 / 94535 | 60000 / 60000 | 2642 / 2588 | 27311 / 34535 | −286 |
| ah-count-06-cancel · error | — / 10 | — / 39 | — / 127961 | — / 90000 | — / 3277 | — / 37961 | — |
| ah-sum-03-ingest · error | 3 / — | 2 / — | 34001 / — | 20000 / — | 490 / — | 14001 / — | — |

## Dos errores

Primera pasada, 10/12 pares verificados. `cancel` candidato gastó 47 907 tokens y `ingest` base, 5 521. En conjunto, 13/13 solicitudes HTTP 200, 0/13 bloqueos y 0/41 resultados de herramienta con error. El observador registró 0 fallos de proveedor y 0 reintentos en ambos turnos. Pasaron los 2/2 intentos reanudados, uno por brazo.

`error` es el estado de la verificación de un turno completado. Un turno que falla se registra como `infra`. Ambas tareas usan `json-subset`, que devuelve `error` para JSON inválido y `fail` para JSON válido que no coincide. El proceso verificador también puede devolver `error` por un fallo propio. Los recibos omiten el texto final, `detail` y `checks`. Con un caso de 12 intentos iniciales en cada brazo, la causa concreta y su relación con el brazo quedan indeterminadas. [Evaluador SDK](../../alaira-core/src/hosts/dsh-sdk/evaluator.ts) · [Mapeo del recibo](../eficiencia/round/attempt.ts) · [Verificador JSON](../../alaira-core/src/tasks/verifiers.ts) · [Proceso verificador](../../alaira-core/src/tasks/verifier-child-runner.ts)

## Tokens

En los intentos verificados, base usó **214 521 / 12 = 17 877** tokens por tarea y candidato **172 539 / 12 = 14 378**, redondeados. Ahorro neto de 41 982 tokens en 12 pares, con 10/12 deltas favorables. `index`, `cancel` e `ingest` aportan 33 871 de esos 41 982. `flush` y `rotate` compensan 14 580 tokens del ahorro. Sumando también los intentos con error, el costo observado es **220 042 / 12** en base y **220 446 / 12** en candidato, 404 tokens más en total.

La primera solicitud del preflight local baja de 9 140 a 6 312 bytes. La diferencia de 2 828 bytes también aparece en las primeras solicitudes de los 12/12 pares reales. Las tres tareas `chain` mantienen 21 solicitudes y 24 herramientas por brazo. Ahorran 13 716 tokens en 21 solicitudes emparejadas, con 637–687 tokens menos en cada una. En otros pares cambió la trayectoria, por ejemplo, `index` pasa de 7 a 4 solicitudes y de 33 a 29 herramientas, mientras `flush` sube de 4 a 6 solicitudes. Los bytes del primer cuerpo y los libros de uso no permiten asignar una cifra exacta de tokens al prompt en toda la ronda.
