# 06 — Ejecución, persistencia y CLI

## 1. Captura del artefacto (único cambio al evaluador)

En `DshSdkEvaluateOptions` agregar `onArtifact?: (artifact: CandidateArtifact) => void`. En `evaluate`, justo antes de `evaluateTaskInVerifierChild(definition, artifact)` del camino normal:

```ts
options?.onArtifact?.(structuredClone(artifact))
```

No cambia prompts, captura, costo ni `fingerprint()`, así que **no** se sube `DSH_SDK_EVALUATOR_VERSION`. Si el callback lanza, el error sigue el camino actual (`DshSdkEvaluationError`). No tocar el evaluador Docker.

## 2. Runner

```ts
// referencia: src/evals/runner.ts
export interface RunnerDeps {
  readonly evaluator: ProductEvaluator
  readonly judge?: JudgePort
  readonly store: EvalRunStore
  readonly artifacts: ArtifactStore
  readonly clock: Clock
  readonly driver: ModelDriverPort
  readonly authority: ProductAuthority
}
export interface RunPlan {
  readonly context: RunContext
  readonly suite: ProductSuite
  readonly split: EvalSplit
  readonly onlySmoke: boolean
  readonly variant: Variant
  readonly patches: readonly string[]
  readonly phase: 'execute' | 'judge' | 'all'
}
```

Por caso (orden del catálogo) y repetición, en serie:

1. `store.openRun(runId, hashValue(context))` una vez, con los campos opcionales omitidos. Si `split` es `test` y la fase no es `judge`, `countTestQuery` una vez.
2. `get(key)`: si ya está liquidada, saltar; si es `infra_error`, `reopen` y seguir. Esto último ocurre como máximo una vez por invocación.
3. `reserve(key)` **antes** de llamar al modelo.
4. `evaluator.evaluate(task, driver, request, authority, { patches, onArtifact })`. `request` = provider, model y maxTokens si existe. Nada más.
5. Guardar artefacto; `artifactHash = hashValue(artifact)`.
6. Medir `wallMs` con `clock` antes y después (mínimo 0).
7. Clasificar (03 §2). Si hay juez y el verificador pasó: juzgar o dejar pendiente (§3).
8. `settle`. Si `isCostBearingError(error)` conservar su costo; si no, `{ unit: 'tokens', total: 0, modelCalls: 0, complete: false }`.

`SIGINT` aborta la señal; la ejecución en curso queda reservada y el próximo arranque la cuenta como abandonada.

## 3. Dos etapas

Con `phase: 'execute'`, un caso que pasó el verificador y necesita juez se liquida como `unknown` / `judge-pending`. `phase: 'judge'` solo procesa esos registros: lee el artefacto, juzga y los reemplaza con `resolveJudgement(record)`, método adicional de `SqliteEvalRunStore` y de `EvalRunStore` (agregarlo al puerto en PE-4.4) que **solo** acepta pasar de `judge-pending` a otro estado, una vez. Un informe con `judge-pending` es `incomplete`, razón `judge-pending`.

## 4. SQLite

Archivo `evals.sqlite` bajo la raíz del evaluador. Seguir el patrón de `src/tasks/campaign-evidence.ts`: ruta absoluta, archivo regular sin enlace simbólico, modo 0600, WAL, `synchronous=FULL`, `trusted_schema=OFF`, `user_version=1`, `application_id=0x414C4556`, tablas `STRICT`, y negarse a reutilizar otra base.

```sql
CREATE TABLE runs(run_id TEXT PRIMARY KEY, context_digest TEXT NOT NULL) STRICT;
CREATE TABLE executions(
  run_id TEXT NOT NULL, variant_key TEXT NOT NULL, task_id TEXT NOT NULL, task_version TEXT NOT NULL,
  repetition INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('reserved','settled','reopened')),
  abandoned INTEGER NOT NULL DEFAULT 0, record TEXT,
  PRIMARY KEY(run_id, variant_key, task_id, task_version, repetition)
) STRICT;
CREATE TABLE test_queries(suite_hash TEXT NOT NULL, run_id TEXT NOT NULL, PRIMARY KEY(suite_hash, run_id)) STRICT;
```

`record` es JSON validado al leer. No contiene texto del modelo salvo `judge.explanation`; por eso la base es privada del evaluador. Artefactos: `artifacts/<hash>.json`, escritura exclusiva; si ya existe, comprobar que el contenido tiene ese hash.

## 5. Configuración

```json
{
  "version": 1,
  "runId": "product-2026-12-01",
  "roots": { "evaluator": "C:/…/evals" },
  "suiteDirectory": "C:/…/catalogs/product-v1",
  "reservedCatalogDirectory": "C:/…/catalogs/confirmatory-alaira-owned",
  "host": { "kind": "dsh-sdk", "command": "C:/…/bin.js", "patches": ["C:/…/model-route.cordis.patch.yml"] },
  "profileDirectory": "C:/…/perfil",
  "gpu": { "lockPath": "C:/…/gpu.lock" },
  "variants": [{ "key": "local-a", "provider": "…", "model": "…", "pricing": { "kind": "local" } }],
  "judge": { "kind": "loopback", "baseUrl": "http://127.0.0.1:8081", "provider": "local", "model": "…" },
  "turnTimeoutMs": 600000
}
```

Opcionales: `profileDirectory`, `judge`, `gpu`, `turnTimeoutMs`, `host.patches`. `gpu` es obligatorio si alguna variante es `local` o hay juez loopback. La raíz del evaluador no puede estar dentro del directorio de casos ni del perfil.

El hogar de DSH de cada evaluación está vacío: `host.patches` debe registrar el adaptador del modelo. La forma exacta depende de la versión de DSH; hay un ejemplo con modelo simulado en `test/hosts/dsh-sdk-real.test.ts` y otro en `hosts-patches/tool-probe-model.patch.yml`. No inventar ids de plugins.

Todas las variantes de una corrida comparten patches de host, perfil y casos. `hostDigest` = hash de SHA-256 de `command` y de cada patch, en orden. Limitación: no cubre las dependencias de DSH; anotar commit de DSH en la evidencia.

## 6. CLI

`main.ts` acepta primero la palabra `eval` y delega; `validate`, `plan` y `run` no cambian.

| Comando | Efecto | Modelo |
|---|---|---|
| `alaira eval validate <config>` | Carga suite, política y muestras; imprime tamaños | no |
| `alaira eval run <config> --split dev\|test [--smoke] [--phase execute\|judge\|all]` | Ejecuta/reanuda | sí |
| `alaira eval report <config> --split dev\|test` | Recalcula desde el registro y escribe informes | no |
| `alaira eval diagnose <config>` | Diagnóstico de `dev` | no |
| `alaira eval calibrate <config> --labels <archivo>` | Compara juez y etiquetas | sí |
| `alaira eval receipt <config>` / `verify-receipt <archivo>` | 07 | no |
| `alaira eval drift <config> --date AAAA-MM-DD` | 08 | sí |

Salida: 0 correcto; 1 error o configuración inválida; 2 uso; 3 evaluación válida que no alcanza (`rejected`, `incomplete`, smoke fallido). `provisional` devuelve 0 en `report` y 3 en `verify-receipt`. Un `eval run` interrumpido devuelve 130. `--smoke` solo con `--split dev`.

## 7. Informe

`reports/<runId>-<split>.json` y `.md`: identidad (todos los hashes), tabla variante × precisión × intervalo × costo × duración × estado, familias, inestables, críticos, razones, selección, McNemar, consultas de `test`, limitaciones. En `test` **no** se listan ids de casos, checks ni explicaciones: solo agregados (los críticos, como recuento). El JSON sigue la misma regla. En `dev` sí se detallan.

Escapar `|` y saltos de línea en Markdown. Escritura atómica (archivo temporal y `rename`).
