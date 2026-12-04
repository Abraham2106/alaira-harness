# Fase 6 — Lotes

## PE-6.1 — Noche local y puerto de lotes

**Leer.** 08 §1.
**Archivos.** `scripts/eval-nightly.mjs`; tipos de lote en `ports.ts`; `src/evals/batch-judge.ts` (domain: ids y conciliación; agregar su capa no hace falta, la cubre `src/evals/*`); pruebas.
**Noche.** Argumentos `--config`, `--split`, `--phase execute|judge`, `--deadline <ISO>`. Una invocación por etapa; no arranca servidores. Al vencer el plazo envía cancelación, espera a que el hijo cierre y sale 130. En Windows comprobar el mecanismo real: si una señal mata sin limpieza, usar un canal IPC para pedir aborto.
**Lotes.** Conciliación pura: igualdad exacta de ids, duplicados y desconocidos rechazan; ausentes fallan. Almacén de intentos: `intent → submitted → ended`, en archivo JSON atómico bajo la raíz. Intento sin id exige intervención.
**Pruebas.** Desorden, faltante, duplicado, desconocido, expirado; reinicio en cada estado; un lote no se reenvía; plazo vencido; bloqueo ocupado; suite no se declara completa.
**Aceptación.** Proceso interrumpido y reanudado con dobles, mismo conjunto de claves liquidadas (N1).
**Commit.** `feat(evals): resumable nightly stages and batch reconciliation`

## PE-6.2 — Adaptador remoto (bloqueado por OD-2)

**Leer.** 05 §7; documentación oficial vigente; `packages/alaira-langchain`.
**Antes de escribir.** El dueño nombra proveedor, modelo, presupuesto máximo y datos permitidos. Anotar enlaces y fecha de consulta.
**Archivos.** `packages/alaira-judge-remote/` con cliente inyectado, juez síncrono y por lotes.
**Detalle.** Comprobar antes de enviar que todos los casos son `authored` o `real-sanitized` y están aprobados; `live` prohibido salvo autorización adicional. Presupuesto conservador antes del envío. Clave solo del entorno del padre y nunca en `env` de DSH (hoy `DshLaunch.env` hereda `process.env`: pasar un entorno explícito filtrado en toda corrida que tenga claves).
**Pruebas.** Contrato con cliente falso, sin red. Una prueba real solo si el dueño la autoriza con costo máximo.
**Commit.** `feat(evals): optional remote batch judge`
