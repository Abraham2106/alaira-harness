# Marcador de la ablación

Generado por `scripts/score.py`. N3 (modelo local / GPU real): **0**. Las réplicas y el juez usaron modelos por API.

| Réplica | Tarea | Condición | Sondeos /7 | Juez /3 | Total /10 | Sondeos fallidos |
|---|---|---|---:|---:|---:|---|
| r233db0 | T1 | A | 7 | 3 | 10 | — |
| r582c47 | T1 | A | 7 | 3 | 10 | — |
| rd2c3f6 | T1 | A | 7 | 3 | 10 | — |
| r69dcc5 | T1 | B | 7 | 3 | 10 | — |
| r880c2f | T1 | B | 7 | 2 | 9 | — |
| rc74668 | T1 | B | 6 | 2 | 8 | report |
| r89fa86 | T1 | C | 7 | 3 | 10 | — |
| r998e2a | T1 | C | 7 | 3 | 10 | — |
| rf63e1e | T1 | C | 6 | 3 | 9 | stress |
| r7bf043 | T2 | A | 7 | 3 | 10 | — |
| ra31e0a | T2 | A | 7 | 3 | 10 | — |
| rb33a0b | T2 | A | 7 | 3 | 10 | — |
| r09b971 | T2 | B | 7 | 3 | 10 | — |
| r2aa25b | T2 | B | 7 | 3 | 10 | — |
| rc2e813 | T2 | B | 6 | 3 | 9 | no_percent |
| r4e05a2 | T2 | C | 7 | 3 | 10 | — |
| r7d3740 | T2 | C | 7 | 3 | 10 | — |
| rcb1315 | T2 | C | 7 | 3 | 10 | — |

| Mediana | A | B | C |
|---|---:|---:|---:|
| T1 | 10 | 9 | 10 |
| T2 | 10 | 10 | 10 |

**Gana la condición C** según la regla prerregistrada.

## Documentos abiertos

| Documento | Réplicas que lo abrieron / réplicas que lo tenían |
|---|---:|
| `AGENTS.md` | 2/18 |
| `ESTADO.md` | 6/6 |
| `ROADMAP.md` | 5/6 |
| `alaira-core/AGENTS.md` | 6/6 |
| `alaira-core/README.md` | 9/12 |
| `docs/arquitectura.md` | 7/12 |
| `docs/decisiones.md` | 1/6 |
| `docs/evals.md` | 12/12 |
| `docs/modelo-local.md` | 6/12 |

El `AGENTS.md` raíz se carga solo en el prompt de sistema: esa fila cuenta únicamente las veces que además se abrió.
Rutas fuera de la réplica hacia el workspace real o carpetas del usuario: 0/18.

## Límites

- T2: las réplicas conservaban los JSON de las evaluaciones locales del 2026-11-26, así que `n3_runs = 0` como respuesta correcta es discutible. Las 9 respondieron 0; no separa condiciones.
- Las notas quedaron pegadas al máximo: estas dos tareas no distinguen diferencias pequeñas.
- 3 réplicas por celda.
