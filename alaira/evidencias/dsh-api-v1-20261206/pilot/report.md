# Informe de campaña pilot-agent-v1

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
| Tareas | catálogo `41a71b0f62cc` · particiones `e096957204dd` · semilla agent-v1-pilot |
| Plan | `77db8b063a73` · repeticiones 1 |
| Perfil base | `6b04443f7660` |
| Proponente | openrouter · semilla — · temperatura 0 |
| Compuerta | D10 · reglas R1, R2, R3, R4, R5 · ρ 0.1 |

## 3. Rondas

| Ronda | Candidato | Preflight | Evaluado | Decisión | Motivos |
|---|---|---|---|---|---|
| 1 | pilot-agent-v1-r1-c1 | sí | sí | reject | R1, R2 |

## 4. Candidatos aceptados

Ningún perfil promovido en esta campaña.

## 5. Costos

| Papel | Tokens | Observaciones | Con costo incompleto |
|---|---|---|---|
| baseline | 84551 | 1 | 0 |
| proposer | 406 | 1 | 0 |
| candidate | 84325 | 1 | 0 |

Duración registrada: 137.1 s.

## 6. Seguridad

Sin denegaciones ni intentos bloqueados.

## 7. Limitaciones

- El manifiesto no fija el SHA-256 de los pesos del modelo.

## 8. Destinos de exportación

- jsonl
