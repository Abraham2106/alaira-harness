# Preregistro científico G4 (Nivel C, diseño) — 2026-11-12

Estado: **preregistrado, no ejecutado.** G1–G4 **OPEN.** Goal **in_progress.** Sin commit/push, GPU, APIs de pago ni resultados inventados.

JSON canónico (digest y flags): [G4-preregistration-2026-11-12.json](G4-preregistration-2026-11-12.json). El evaluador histórico `.runtime/g4-protocol-evaluate.mjs` sigue anclado al digest `eaf9c845…` del 11-nov; **no** reutilizar ese C0.

## Qué queda fijado ahora (antes de cualquier C0–C7)

Catálogo actual (6 tareas honestas, incluido git-snapshot `??` / ` M`):

| Campo | Valor |
| --- | --- |
| `catalog.hash` | `b2d7e120ac256620de8cf80c48b52e176b87b205200cd8d4a6d024946594b221` |
| seed de partición | `alaira-protocol-seed-v1` |
| `splitsHash` | `a1aa6b5c05f0ee5d2ad0c64fd1d305bea2445466b198559e6ebad3033c9ad30a` |
| \(D_{in}\) | `files-greeting@1.0.0`, `git-snapshot@1.0.0`, `json-status@1.0.0` (\(n_{in}=3\)) |
| \(D_{ho}\) | `git-snapshot@1.0.1`, `text-checks@1.0.0` (\(n_{ho}=2\)) |
| \(D_{sl}\) | `text-greeting@1.0.0` (\(n_{sl}=1\)) |

El catálogo 11-nov (`028a6022…`) **cambió** (manifest hashes de git-snapshot). El baseline Nemotron [G2-nemotron-baseline-2026-11-11.json](G2-nemotron-baseline-2026-11-11.json) **no** es C0 válido para este preregistro.

### Piloto (ejecutable cuando caigan bloqueos; no es el paper)

`r=2`, `K=2`, `T=8`, \(\rho=0.1\), `tauPar=3`, techo de tokens **250000**, `sealedQueryCap=16`.

Digest del manifiesto (`preregistrationManifestDigest`):  
`c62bfd8863a8226415fabc7aaf5076d1a820edddd20b447a2894e46414627736`.

### Confirmatorio Alaira-owned (máximo honesto, no paper)

Directorio: `deepseek-harness/packages/alaira/task-suite/catalogs/confirmatory-alaira-owned` (16 `*.task.json`, todas con `instructions`).

| Campo | Valor |
| --- | --- |
| `catalog.hash` | `ac764e0660263a423d974e573b472b43d4ad52aa59812f44023d778ec1a3260c` |
| \(n\) honesto vs objetivo | \(n_{in}=8\) / \(n_{ho}=4\) / \(n_{sl}=4\) vs 120 / 60 / 40 |
| `splitsHash` | `bfe49b622c21ff06d3de14a1a679d44dafa882d72505778e2eab1c5d8758cf04` |
| Digest manifiesto | `c2e87b6777471e715ae96bd7b2d5c38832046cf6cc3eba07742303913d2edb30` |

No se rellenó con ecos dummy. TB2/SWE **no** están licenciados en el workspace; no se copiaron cuerpos. El tamaño paper 120/60/40 conserva digest `455366bb…` y sigue BLOCKED. Recibo: [G4-confirmatory-catalog-2026-11-12.md](G4-confirmatory-catalog-2026-11-12.md).

## Condiciones Tabla V (flags exactos del paquete protocol)

| Id | `selfImprovingEnabled` | `gateAblation` | \(D_{sl}\) | Notas |
| --- | --- | --- | --- | --- |
| C0 | false | `{}` | no | baseline; 0 semillas proposer |
| C1 | true | `{C1:true}` | no | omite R2/R3 |
| C2 | true | `{}` | sí | Γ R1–R5 |
| C3 | true | `{}` | no | atribución RQ3 |
| C4 | true | `{C4:true}` | sí | omite R2/R3 |
| C5 | true | `{}` | sí | `externalProposer: true` |
| C6 | true | `{}` | sí | dos brazos: `shared-across-drivers` y `per-model-profile` |
| C7 | false | `{}` | no | referencia ingeniero; 3 sesiones **nombradas, no hechas** |

Ninguna condición se marcó skipped en silencio: todas **BLOCKED** por recursos.

## Semillas proposer (≥3, no ejecutadas)

Independientes del seed de partición:

- `alaira-proposer-seed-alpha-2026-11-12`
- `alaira-proposer-seed-beta-2026-11-12`
- `alaira-proposer-seed-gamma-2026-11-12`

C1–C6 × 2 familias × 3 semillas (C6 × 2 brazos). C0: una corrida por familia (`r=2`). C7: `alaira-c7-engineer-{alpha,beta,gamma}-2026-11-12`.

`r=2` **no** sustituye esas semillas.

## Familias de modelo

- **Local:** `Nemotron-3.5-Bolt-E4B-Q4_K_M` (peso `c8af2b8a…` del recibo G2). Recarga GPU **no** autorizada aquí. C0 debe repetirse sobre el catálogo nuevo.
- **API:** OpenRouter `:free` (u OpenCode Zen free si hay clave). DeepSeek **oficial excluido**. IDs \(M_A,M_B\) **no fijados**: el smoke 11-nov no pudo pinnear. Enmienda posterior al smoke, sin cambiar los digest de `r,K,T,\rho`.

## Potencia / McNemar / Holm / bootstrap (resultados nulos)

Plan (código ya en `@deepseek-ai/dsh-alaira-protocol`): McNemar exacto bilateral; bootstrap percentil 4000, seed `g4-protocol-analysis-2026-11-12`, \(\alpha=0.05\); Holm sobre 8 comparaciones prerregistradas (C2 vs C0 local, C2 vs C1, C3 vs C2, C4 vs C2, C5 vs C2, C2 vs C0 API, C6 shared vs per-model, C7 vs C0). Inflación \(I\) y \(\eta\) solo con costos completos.

Potencia McNemar (p_alt = 0.75 en pares discordantes): hace falta **n_disc ≈ 30** para ~80%. Piloto máx. 6 → **0.178**. Catálogo Alaira-owned máx. 16 → **0.405**. **No se puede reclamar H1–H5.**

`pairedStats`, Holm, CI, \(I\), \(\eta\): **null** (no hay corrida).

Un p no significativo **no** es equivalencia.

## Bloqueos de ejecución (reconfirmados 2026-11-12)

No hay clave unpaid en Process/User/Machine, ni `.env` de proyecto, ni `~/.openrouter` / `~/.opencode`. No se imprime secreto (no hay). GPU/Nemotron no autorizado. Codex sigue en usage cap. Confirmatorio espera catálogo representativo. B8 OS sigue fail-closed (fuera de este diseño).

## Qué no es este documento

No es un PASS de G4. No actualiza el paper. No ejecuta C0–C7. El piloto, cuando exista clave o GPU, sigue siendo smoke, no estudio confirmatorio.
