# R2 (cobertura de auditoría): qué es, qué bloquea y la ruta

> **Histórico:** retrata un estado anterior. El estado actual está en [PLAN.md](PLAN.md).

> **Corregido por `PLAN-R2.md` (resultados locales, no versionados) (2026-12-06), con corridas reales.** R2 es el único motivo de rechazo con el host `openrouter`. Pero antes de R2 falla el host `dsh-sdk` del CLI (no tiene proveedor OpenRouter), y con la auditoría puesta las tareas con fixtures generan violaciones, porque la política bloqueada niega todas las herramientas. La ruta B ya se probó de punta a punta y promovió un perfil. Ver la tabla de correcciones en la sección 2 de `PLAN-R2.md`.

Estado a 2026-12-06, rama `main` local del repo. Cada hecho lleva archivo y línea o la forma de comprobarlo. Lo que no se pudo comprobar está en la sección 8.

## 1. Qué es R2

Una de las cinco reglas de la compuerta de aceptación (R1–R5) del ciclo RSI. Definición en `alaira-core/src/gate/rules.ts` (regla `R2_NO_VIOLATIONS`): cero violaciones duras de política en held-in y held-out, **y** una cobertura de auditoría desconocida no puede pasar.

R2 se cumple solo si se dan las dos cosas:
1. La auditoría cubre todas las llamadas del experimento (`candidate.policyAuditComplete === true`).
2. Dentro de esa auditoría hay 0 violaciones.

El recibo de auditoría sale del plugin `tool-policy` de DSH (`readEvaluationAudit`, `packages/alaira/tool-policy/src/index.ts:217`). El comentario del código aclara que un resultado reconciliado no basta como cobertura: un llamador de confianza debe certificar además el despacho y el estado terminal de la corrida.

## 2. Dónde está en el roadmap

- `alaira/ROADMAP.md` y `alaira/docs/PLAN.md` **no nombran R2**. Es un requisito oculto dentro de la **fase 4** (primera campaña por DSH). La fase 4 describe el cableado de `patches` al host `dsh-sdk`, pero no la auditoría.
- Hay dos `ROADMAP.md` distintos: `alaira/ROADMAP.md` (en el repo) y `ROADMAP.md` en la raíz de la carpeta de trabajo del usuario. No se comparó cuál manda.

## 3. Por qué bloquea hoy

Cadena exacta, en `alaira-core/src/launcher/compose.ts:183-204`:
- Sin evaluador auditado inyectado y sin evaluador de prueba, la compuerta se configura con `r2AuditCoverage: 'unavailable'`.
- `gate.ts:119` añade `r2-audit-unavailable` y `rules.ts` hace falso R2. Ningún candidato se promueve.

`CampaignRunSeams.auditedDshEvaluator` (`compose.ts:65`) activa el modo `required`. El código dice que solo lo elige el host que embebe, nunca una clave de config del CLI. **Hoy solo lo usa un test con un evaluador simulado** (`alaira-core/test/launcher/launcher.test.ts:421-453`: casos limpio, violación y auditoría incompleta). No hay ningún programa que lo construya con un evaluador real.

## 4. Piezas que ya existen

| Pieza | Dónde | Para qué |
|---|---|---|
| Productor del recibo | `packages/alaira/tool-policy`, `packages/alaira/audit` | Registra qué herramientas se intentaron y cuáles se negaron |
| Evaluador en Docker | `alaira-core/src/hosts/dsh-sdk/docker-evaluator.ts` (`auditDeployment`, línea 20; lee el recibo en línea 95) | Corre DSH en un contenedor fijado por hash |
| Evaluador en el host con auditoría aislada | `alaira-core/src/hosts/dsh-sdk/evaluator.ts:40,115-123` y `isolated-audit.ts:56` (`IsolatedDshPolicyAudit`) | Auditoría compuesta por el host, módulos fijados por bytes, una base de política privada por trabajo |
| Script de imagen auditada | `alaira-core/test/hosts/stage-audited-private-model-image.sh` | Fixture de CI con modelo privado sin clave; no es para un modelo por API |
| Parche sin delegación | `alaira-core/hosts-patches/evaluation-no-delegation.cordis.patch.yml` | Hace que el costo del agente raíz sea el costo total |

## 5. Dos rutas posibles

**Ruta A: Docker (`DockerDshSdkTextEvaluator`).** Comprobado que **no sirve tal cual para un modelo por API**: `docker.ts:1,14` dice "network-disabled" y "no host files, credentials, GPU or network are mounted". Sirve para modelos sin red, como el fixture privado. Además el daemon de Docker no estaba corriendo en esta sesión (`docker info` falló al conectar con el pipe de Docker Desktop).

**Ruta B: `DshSdkTaskEvaluator` con `isolatedAudit`.** Corre en el host, con red, y compone la auditoría con módulos fijados por hash (`auditModule`, `policyModule`, `lockedBridge`, `sdkServer`, `revision`, `maxRecords`). Es la candidata para un modelo por API. **No se probó extremo a extremo**; hay que confirmar que `launch.profile` sea `sdk` y que ese flujo funcione con OpenRouter (restricción de `evaluator.ts:115`).

Ambas devuelven `policyAudit: { state, violations }` y se inyectan como `auditedDshEvaluator`.

## 6. Qué falta construir

Un programa anfitrión (script en `alaira/`, no una clave de config) que:
1. Construya el evaluador de la ruta elegida.
2. Llame `runCampaignFromConfig(config, { auditedDshEvaluator })`.
3. Deje el manifiesto con `r2AuditCoverage: "required"`.

Y, para la fase 4, añadir `patches` al host `dsh-sdk` (`alaira-core/src/launcher/config.ts` y `compose.ts`) y crear `campanas/dsh-api-v1/config.json`.

## 7. Cómo comprobar que R2 funciona

1. **Contrato (ya existe, N0/N1):** `launcher.test.ts` cubre limpio, violación (`R2`) y auditoría incompleta (`R2` más `r2-audit-incomplete`). Sigue en verde tras el cambio.
2. **Real, caso aceptable:** campaña corta con Tinsel donde el candidato mejora; esperado `r2AuditCoverage: required` en el manifiesto, recibo `complete` con 0 violaciones, ronda aceptada, informe con hash de los módulos pinned.
3. **Real, controles negativos** (fase 5): un candidato que intenta algo denegado debe salir `R2`; uno con auditoría truncada `r2-audit-incomplete`. Si la compuerta acepta cualquiera, R2 no funciona.
4. **Prueba de "no es de adorno":** correr la misma campaña con la auditoría deshabilitada debe volver a rechazar todo con `r2-audit-unavailable`.

Se reporta por separado lo simulado (N0/N1) y lo real (N3), con denominadores exactos, como exige `AGENTS.md`.

## 8. Lo que no está comprobado

- Que la ruta B funcione de punta a punta con OpenRouter y con `stealth/tinsel-alpha`.
- Qué recibo exacto produce `tool-policy` con la composición de `isolatedAudit`, y si sale `state: complete` en una corrida real.
- Cuál de los dos `ROADMAP.md` manda.
- Si el costo de una campaña de 2–3 rondas con `agent-v1` cabe en el modelo gratis (límites de tasa de OpenRouter).

## 9. Después de R2

| Fase | Objetivo | Ruta | Prueba |
|---|---|---|---|
| 2. Costo | R3 decide con costo real | Hoy `complete: true` pero con tarifa declarada 0; falta un recibo con tarifa verificada | Corrida con costo completo y tarifa comprobada |
| 3. `agent-v1` | Tareas de agente con margen | 20–30 tareas con verificadores deterministas; modelo que falle una parte clara | La base no sale ni 0% ni 100% |
| 4. Primera campaña | Campaña RSI completa por DSH | `patches` en el host `dsh-sdk`, config `dsh-api-v1`, `alaira run` 2–3 rondas | Informe con cada candidato aceptado o rechazado y por qué |
| 5. Skills y controles | Editar skills y probar la compuerta | Permitir skills (hoy `compose.ts` rechaza todo salvo prompts) y tres controles con modelo real | Defecto plantado corregido, cambio que empeora rechazado, ciclo recuperado tras caída |
| 6. Local y sellado | Nemotron en la RTX 2050 y C0/C1/C2 | `alaira-core/scripts/local-model.mjs serve` | En pausa por nota del usuario (2026-11-27) |

## 10. Cómo se verificó este documento

Lectura directa del código en la raíz del repo en esta sesión: `rules.ts`, `gate.ts`, `compose.ts`, `docker.ts`, `docker-evaluator.ts`, `evaluator.ts`, `isolated-audit.ts`, `launcher.test.ts`, `stage-audited-private-model-image.sh`, `alaira/docs/PLAN.md`, `alaira/ROADMAP.md`. No se ejecutó ninguna campaña ni se levantó Docker para escribirlo.
