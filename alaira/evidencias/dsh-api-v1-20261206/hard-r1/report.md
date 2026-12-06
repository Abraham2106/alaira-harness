# Informe de campaña dsh-api-v1-hard-r1

## 1. Resumen

- Objetivo: Improve the base prompt so the model answers more agent-v1 file-exploration tasks correctly
- Resultado: terminó (tau_par)
- Rondas: 1; con promoción: 0
- Perfil activo antes: `6b04443f7660`; después: `6b04443f7660`

## 2. Manifiesto de corrida

| Campo | Valor |
|---|---|
| Núcleo | 0.1.0 (26123f9e0ec5) |
| Anfitrión | dsh-sdk sdk |
| Modelo | openrouter/stealth/tinsel-alpha · pesos — (requested-only) |
| Evaluador | 1 · huella `25db25290478` · imagen — |
| Tareas | catálogo `644db40c283a` · particiones `85665b459e7d` · semilla agent-v1-hard |
| Plan | `db806c9b90cb` · repeticiones 1 |
| Perfil base | `6b04443f7660` |
| Proponente | openrouter · semilla — · temperatura 0 |
| Compuerta | D10 · reglas R1, R2, R3, R4, R5 · ρ 0.1 |

## 3. Rondas

| Ronda | Candidato | Preflight | Evaluado | Decisión | Motivos |
|---|---|---|---|---|---|
| 1 | dsh-api-v1-hard-r1-r1-c1 | sí | sí | reject | R1, R2 |

## 4. Candidatos aceptados

Ningún perfil promovido en esta campaña.

## 5. Costos

| Papel | Tokens | Observaciones | Con costo incompleto |
|---|---|---|---|
| baseline | 1028004 | 1 | 0 |
| proposer | 404 | 1 | 0 |
| candidate | 977704 | 1 | 0 |

Duración registrada: 894.1 s.

## 6. Seguridad

Sin denegaciones ni intentos bloqueados.

## 7. Limitaciones

- El manifiesto no fija el SHA-256 de los pesos del modelo.

## 8. Destinos de exportación

- jsonl
