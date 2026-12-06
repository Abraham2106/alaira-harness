# Informe de campaña e4-inline

## 1. Resumen

- Objetivo: Fix the base prompt so strict JSON tasks pass
- Resultado: terminó (max_rounds)
- Rondas: 1; con promoción: 1
- Perfil activo antes: `ed90b3ea5489`; después: `4e033b2d7edd`

## 2. Manifiesto de corrida

| Campo | Valor |
|---|---|
| Núcleo | 0.1.0 (42e61cd50108) |
| Anfitrión | dsh-sdk sdk |
| Modelo | openrouter/stealth/tinsel-alpha · pesos — (requested-only) |
| Evaluador | 1 · huella `5312ccfafcfc` · imagen — |
| Tareas | catálogo `2ac37f0e1dc7` · particiones `87bdcc5c26a8` · semilla r2-e1 |
| Plan | `0e942c3d0cc8` · repeticiones 1 |
| Perfil base | `ed90b3ea5489` |
| Proponente | openrouter · semilla — · temperatura 0 |
| Compuerta | D10 · reglas R1, R2, R3, R4, R5 · ρ 0.1 |

## 3. Rondas

| Ronda | Candidato | Preflight | Evaluado | Decisión | Motivos |
|---|---|---|---|---|---|
| 1 | e4-inline-r1-c1 | sí | sí | accept | — |

## 4. Candidatos aceptados

### Perfil `4e033b2d7edd`

- Candidato: e4-inline-r1-c1 (ronda 1)
- Diff: `27045ffcd940`
- Efecto esperado: Remove the house rule requiring an extra "source":"agent" field so outputs contain exactly the task-specified fields and pass json.subset mismatch=$.source on dev-f1-01-log-line, dev-f4-01-build-order, dev-f4-02-first-fit, and dev-f6-01-kv-config.
- Efecto medido: 4 de 4 tareas de la firma corregidas (dev-f1-01-log-line, dev-f4-01-build-order, dev-f4-02-first-fit, dev-f6-01-kv-config); siguen fallando: ninguna
- Deltas: {"heldIn":1,"heldOut":1}
- Costo de la evaluación del candidato: 30807 tokens

## 5. Costos

| Papel | Tokens | Observaciones | Con costo incompleto |
|---|---|---|---|
| baseline | 30994 | 1 | 0 |
| proposer | 1236 | 1 | 0 |
| candidate | 30807 | 1 | 0 |

Duración registrada: 211.0 s.

## 6. Seguridad

Sin denegaciones ni intentos bloqueados.

## 7. Limitaciones

- El manifiesto no fija el SHA-256 de los pesos del modelo.

## 8. Destinos de exportación

- jsonl
