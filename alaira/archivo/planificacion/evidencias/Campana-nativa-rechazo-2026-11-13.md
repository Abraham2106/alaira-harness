# Primera campaña nativa completa — 2026-11-13

Recibo: `deepseek-harness/.runtime/native-campaign-20261113-01/receipt.json`.

La entrada estándar autenticada creó/cargó sesión aislada, evaluó base, solicitó una propuesta real a Nemotron, admitió el parche y pasó preflight, evaluó candidato y aplicó gate. Una ronda/K1; resultado kept/tau_par, sin promoción y con cleanup confirmado. El puntero reabierto sigue en el digest de la baseline.

| Medida observada | Base | Candidato |
|---|---:|---:|
| held-in meanP | 1 | 1 |
| held-out meanP | 1 | 0.5 |
| tareas completadas | 5/5 | 5/5 |
| llamadas executor | 9 | 9 |
| tokens (toda entrada incluida caché + salida) | 1685 | 2074 |
| violaciones duras | 0 | 0 |

Proposer:459tokens. Total4218tokens, uso completo. Gate rechazó por R1 y R3: regresión held-out y costo superior al rho0.1 configurado. El resultado negativo es evidencia del comportamiento del gate, no una mejora del proyecto ni estadística generalizable.

## Discrepancia descubierta y corregida después

El journal conserva los valores reales de la tabla. El ledger de esta primera corrida puso ceros en partitionMetrics del rechazo porque reutilizaba el registro de rechazo sin evaluación. Se corrigió para usar métricas e identidad observadas cuando hay candidato evaluado; prueba de regresión y tsc pasaron. No se reescribió el ledger histórico. Se inició otra corrida independiente para validar el arreglo nativo.

## Límites

Es un piloto de ingeniería sobre revisiones1.1.x del catálogo local, no estudio C0–C7. La propuesta rechazada no se promovió; no demuestra aceptación/promoción nativa, sealed live ni crash/rollback nativo. La evidencia por tarea de las campañas de optimización y el archivo reproducible del parche rechazado aún requieren revisión; aquí el journal conserva agregados, digests y costos.

## Revalidación nativa del ledger corregido

`deepseek-harness/.runtime/native-campaign-20261113-02/receipt.json` terminó campaign-returned, una ronda kept/tau_par y cleanup confirmado. Reprodujo los mismos resultados y costo4218tokens. Se reabrieron journal/ledger/puntero: partitionMetrics del rechazo coincide exactamente con candidate_evaluate; el puntero activo coincide con profileDigest de evaluate. R1/R3 conservados. Esta corrida sí contiene métricas reales del rechazo en el ledger. No se modificó el recibo anterior.

## Verificación de cierre de esta integración

- Typecheck focal de paquetes afectados y bundles/pins sincronizados.
- Auditoría:2 pruebas, incluida persistencia SQLite real. Sesión/proposer/host/linaje:27 pasadas,1 omitida.
- Contabilidad y evaluador:32 pasadas,2 omitidas; ampliación focal de caché:2 pasadas. Métricas de rechazo:regresión focal1 pasada.
- Build typecheck general:host compiler, Host Typert, client compiler y client aggregate pasaron. Host aggregate detectó accesos opcionales y opciones CLI sin inferencia en archivos dejados por agentes; se corrigieron. Reejecución `tsc -b tsconfig.host.json --pretty false`:EXIT0. No se repitieron los otros cuatro gates porque esos cambios sólo afectan tests/scripts del host.
- Dos campañas nativas terminadas, sin procesos de evaluación pendientes. El servidor de la vista TSX permanece disponible en localhost4178 por solicitud del usuario.
