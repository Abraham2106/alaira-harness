# Informe de campaña dsh-api-v1-r1

## 1. Resumen

- Objetivo: Improve the base prompt so the model answers more agent-v1 file-exploration tasks correctly
- Resultado: terminó (tau_par)
- Rondas: 1; con promoción: 0
- Perfil activo antes: `6b04443f7660`; después: `6b04443f7660`

## 2. Manifiesto de corrida

| Campo | Valor |
|---|---|
| Núcleo | 0.1.0 (42e61cd50108) |
| Anfitrión | dsh-sdk sdk |
| Modelo | openrouter/stealth/tinsel-alpha · pesos — (requested-only) |
| Evaluador | 1 · huella `5ddc8f2fa98d` · imagen — |
| Tareas | catálogo `42141bfd3ea3` · particiones `f4ebc34a34e2` · semilla agent-v1 |
| Plan | `64b48618475a` · repeticiones 1 |
| Perfil base | `6b04443f7660` |
| Proponente | openrouter · semilla — · temperatura 0 |
| Compuerta | D10 · reglas R1, R2, R3, R4, R5 · ρ 0.1 |

## 3. Rondas

| Ronda | Candidato | Preflight | Evaluado | Decisión | Motivos |
|---|---|---|---|---|---|
| 1 | dsh-api-v1-r1-r1-c1 | sí | sí | reject | R1, R2 |

## 4. Candidatos aceptados

Ningún perfil promovido en esta campaña.

## 5. Costos

| Papel | Tokens | Observaciones | Con costo incompleto |
|---|---|---|---|
| baseline | 470063 | 1 | 0 |
| proposer | 446 | 1 | 0 |
| candidate | 494908 | 1 | 0 |

Duración registrada: 379.8 s.

## 6. Seguridad

Sin denegaciones ni intentos bloqueados.

## 7. Limitaciones

- El manifiesto no fija el SHA-256 de los pesos del modelo.

## 8. Destinos de exportación

- jsonl
