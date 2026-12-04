# Catálogo confirmatorio Alaira-owned (diseño, sin resultados) — 2026-11-12

Estado: catálogo **cargable**, no ejecutado. G1–G4 **OPEN.** Sin GPU, APIs de pago, TB2/SWE copiados ni scores inventados.

## Qué se llenó

16 tareas propias (text / files / git-snapshot honestos), cada una con `input.instructions` para `CampaignEvaluator`. Contratos distintos: exact-text trim vs none, text-checks acotado, json-subset plano/anidado/array/null, file-set 1 archivo / 2 archivos / copia de fixture / SHA-256 / `allowExtra`, git add `??` / modify ` M` / add de `note.txt`.

Ruta: `deepseek-harness/packages/alaira/task-suite/catalogs/confirmatory-alaira-owned/`

| | |
| --- | --- |
| `catalog.hash` | `ac764e0660263a423d974e573b472b43d4ad52aa59812f44023d778ec1a3260c` |
| seed | `alaira-protocol-seed-v1` |
| `splitsHash` | `bfe49b622c21ff06d3de14a1a679d44dafa882d72505778e2eab1c5d8758cf04` |
| \(n_{in}/n_{ho}/n_{sl}\) | **8 / 4 / 4** (objetivo paper 120 / 60 / 40) |
| digest manifiesto | `c2e87b6777471e715ae96bd7b2d5c38832046cf6cc3eba07742303913d2edb30` |

Piloto 6 tareas (`c62bfd88…`) **no** se tocó.

## Qué no se hizo

No hay Terminal-Bench 2 ni SWE-bench en el árbol (no licenciados aquí). No se copiaron cuerpos de esos corpus. No se fabricaron 204 tareas dummy de “echo token”. `process`/`network`/`admin` siguen fuera de la lista callable. `pairedStats` sigue null.

El tamaño 120/60/40 (digest `455366bb…`) permanece como **objetivo bloqueado** hasta corpus externo.

## Partición (misma semilla de protocolo)

- **held-in (8):** files-allow-extra, files-digest, files-greeting, git-snapshot@1.0.0, json-array, json-null-field, text-checks, text-greeting
- **held-out (4):** files-from-fixture, git-snapshot@1.0.1, json-status, text-checks-bound
- **sealed (4):** files-two-outputs, git-snapshot-note, json-nested, text-greeting-strict
