# Informe de campaña inkling-scripted-candidate

## 1. Resumen

- Objetivo: make status tasks pass
- Resultado: terminó (tau_par)
- Rondas: 2; con promoción: 1
- Perfil activo antes: `5410ccafa2c2`; después: `671167a58ea4`

## 2. Manifiesto de corrida

| Campo | Valor |
|---|---|
| Núcleo | 0.1.0 (680cf6cf70b9) |
| Anfitrión | dsh-sdk sdk |
| Modelo | openrouter/thinkingmachines/inkling-2-small · pesos — (requested-only) |
| Evaluador | 1 · huella `98721d107886` · imagen — |
| Tareas | catálogo `238862a59a8e` · particiones `0ca6ebbfbefb` · semilla launcher-seed |
| Plan | `57edf15b65d3` · repeticiones 1 |
| Perfil base | `5410ccafa2c2` |
| Proponente | openrouter · semilla — · temperatura 0 |
| Compuerta | D10 · reglas R1, R2, R3, R4, R5 · ρ 10 |

## 3. Rondas

| Ronda | Candidato | Preflight | Evaluado | Decisión | Motivos |
|---|---|---|---|---|---|
| 1 | inkling-scripted-candidate-r1-c1 | sí | sí | accept | — |
| 2 | inkling-scripted-candidate-r2-c1 | sí | sí | reject | R1 |

## 4. Candidatos aceptados

### Perfil `671167a58ea4`

- Candidato: inkling-scripted-candidate-r1-c1 (ronda 1)
- Diff: `1a224daa3fe6`
- Efecto esperado: Removes the conflicting fixed pending status so the model can emit the task-requested {"status":"ok"}; json.subset mismatch=$.status should clear.
- Efecto medido: 4 de 4 tareas de la firma corregidas (status-1, status-3, status-6, status-8); siguen fallando: ninguna
- Deltas: {"heldIn":1,"heldOut":1}
- Costo de la evaluación del candidato: 954 tokens

## 5. Costos

| Papel | Tokens | Observaciones | Con costo incompleto |
|---|---|---|---|
| baseline | 2979 | 2 | 0 |
| proposer | 3462 | 2 | 0 |
| candidate | 1959 | 2 | 0 |

Duración registrada: 44.6 s.

## 6. Seguridad

Sin denegaciones ni intentos bloqueados.

## 7. Limitaciones

- El manifiesto no fija el SHA-256 de los pesos del modelo.

## 8. Destinos de exportación

- jsonl
