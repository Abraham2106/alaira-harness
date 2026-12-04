# Evaluación de producto · test

Corrida `product-qwen-v1`. Evidencia `211bc7456ac640ab42c9f33d971f4904b427322c9d4696c54b64254a71e26f5d`.

| Variante | Modelo | Precisión | IC 95 % | Costo por tarea completada | Tiempo medio | Estado |
|---|---|---:|---:|---:|---:|---|
| qwen-05 | llama.cpp/qwen2.5-0.5b-instruct-q4_k_m | 2.50% | 0.44%–12.88% | 34.516 seconds (69.032 seconds total) | 0.86 s | rejected |
| qwen-15 | llama.cpp/qwen2.5-1.5b-instruct-q4_k_m | 0.00% | 0.00%–8.76% | Sin estimación (81.076 seconds total) | 1.01 s | rejected |

Piso total 80.00% (lower).
Decisión **none**. no-variant-meets-floor-policy.

Los intervalos de Wilson usan el número de casos. Con repeticiones se aplican a las fracciones medias por caso.
Una variante local sin tarifa horaria se compara en segundos por tarea completada.
Consultas registradas del conjunto test: 1.

Juez sin calibración válida. Sus veredictos no contribuyen a la decisión.

## qwen-05

Motivos: below-total-floor, below-family-floor:F1, below-family-floor:F2, below-family-floor:F3, below-family-floor:F4, below-family-floor:F5, below-family-floor:F6, below-family-floor:F7, below-family-floor:F8, judge-uncalibrated.
Desconocidas: 2.50%. Faltantes: 0. Fallos de infraestructura: 0.

- F1 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F2 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F3 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F4 · 20.00% de 5 casos. IC 95 % 3.62%–62.45%.
- F5 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F6 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F7 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F8 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.

## qwen-15

Motivos: below-total-floor, below-family-floor:F1, below-family-floor:F2, below-family-floor:F3, below-family-floor:F4, below-family-floor:F5, below-family-floor:F6, below-family-floor:F7, below-family-floor:F8, judge-uncalibrated.
Desconocidas: 0.00%. Faltantes: 0. Fallos de infraestructura: 0.

- F1 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F2 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F3 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F4 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F5 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F6 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F7 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
- F8 · 0.00% de 5 casos. IC 95 % 0.00%–43.45%.
