# Informe de campaña inkling-v5-20261127

## 1. Resumen

- Objetivo: Improve the harness prompt so the external model passes more product tasks
- Resultado: terminó (tau_par)
- Rondas: 1; con promoción: 0
- Perfil activo antes: `7d0f9318e50e`; después: `7d0f9318e50e`

## 2. Manifiesto de corrida

| Campo | Valor |
|---|---|
| Núcleo | 0.1.0 (73e009b6a3f6) |
| Anfitrión | openrouter chat-completions |
| Modelo | openrouter/thinkingmachines/inkling-2-small · pesos — (requested-only) |
| Evaluador | 1 · huella `36aedf134812` · imagen — |
| Tareas | catálogo `c5de1da5a489` · particiones `4276cb399863` · semilla inkling-v5 |
| Plan | `8eb56045a0bf` · repeticiones 1 |
| Perfil base | `7d0f9318e50e` |
| Proponente | openrouter · semilla — · temperatura 0 |
| Compuerta | D10 · reglas R1, R2, R3, R4, R5 · ρ 0.1 |

## 3. Rondas

| Ronda | Candidato | Preflight | Evaluado | Decisión | Motivos |
|---|---|---|---|---|---|
| 1 | inkling-v5-20261127-r1-c1 | sí | sí | reject | R3 |
| 1 | inkling-v5-20261127-r1-c2 | sí | sí | reject | R3 |

## 4. Candidatos aceptados

Ningún perfil promovido en esta campaña.

## 5. Costos

| Papel | Tokens | Observaciones | Con costo incompleto |
|---|---|---|---|
| baseline | 13641 | 1 | 0 |
| proposer | 3729 | 2 | 0 |
| candidate | 31684 | 2 | 0 |

Duración registrada: 200.7 s.

## 6. Seguridad

Sin denegaciones ni intentos bloqueados.

## 7. Limitaciones

- El manifiesto no fija el SHA-256 de los pesos del modelo.

## 8. Destinos de exportación

- jsonl
