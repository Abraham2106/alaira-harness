# Informe de campaña e1-or

## 1. Resumen

- Objetivo: Fix the base prompt so strict JSON tasks pass
- Resultado: terminó (tau_par)
- Rondas: 1; con promoción: 0
- Perfil activo antes: `ed90b3ea5489`; después: `ed90b3ea5489`

## 2. Manifiesto de corrida

| Campo | Valor |
|---|---|
| Núcleo | 0.1.0 (42e61cd50108) |
| Anfitrión | openrouter chat-completions |
| Modelo | openrouter/stealth/tinsel-alpha · pesos — (requested-only) |
| Evaluador | 1 · huella `2df905e42179` · imagen — |
| Tareas | catálogo `94589a824739` · particiones `a54a25a737dc` · semilla r2-e1 |
| Plan | `be4875ed0926` · repeticiones 1 |
| Perfil base | `ed90b3ea5489` |
| Proponente | openrouter · semilla — · temperatura 0 |
| Compuerta | D10 · reglas R1, R2, R3, R4, R5 · ρ 0.1 |

## 3. Rondas

| Ronda | Candidato | Preflight | Evaluado | Decisión | Motivos |
|---|---|---|---|---|---|
| 1 | e1-or-r1-c1 | sí | sí | reject | R2, r2-audit-unavailable |

## 4. Candidatos aceptados

Ningún perfil promovido en esta campaña.

## 5. Costos

| Papel | Tokens | Observaciones | Con costo incompleto |
|---|---|---|---|
| baseline | 1091 | 1 | 0 |
| proposer | 1090 | 1 | 0 |
| candidate | 914 | 1 | 0 |

Duración registrada: 67.9 s.

## 6. Seguridad

Sin denegaciones ni intentos bloqueados.

## 7. Limitaciones

- El manifiesto no fija el SHA-256 de los pesos del modelo.

## 8. Destinos de exportación

- jsonl
