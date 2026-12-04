# 07 — Smoke y bloqueo de fusión

## 1. Dos controles

| Control | Cuándo | Qué detecta | Necesita |
|---|---|---|---|
| **A. Estructural** | Todo cambio | Código, capas, casos y contratos rotos | Node |
| **B. Smoke de precisión** | Si cambia el sujeto evaluado | Caída de calidad | Modelo, DSH, quizá GPU |

A no mide precisión del modelo. No llamarlo "eval aprobada".

## 2. Sujeto

Rutas que hacen obligatorio B: `src/hosts/dsh-sdk/**`, `hosts-patches/**`, `catalogs/product-v1/**`, `src/evals/**`, `src/tasks/**`, `src/launcher/eval-*.ts` y el directorio de perfil configurado si está dentro del repositorio.

`subjectDigest`: SHA-256 de las líneas `modo blob ruta` de `git ls-files -s -z` para esas rutas, ordenadas. Exige que no haya modificaciones ni archivos sin seguimiento ahí; si los hay, `DIRTY_SUBJECT`. El perfil fuera de Git se cubre con `profileDigest` = hash de rutas y SHA-256 de sus archivos (sin enlaces simbólicos).

## 3. Regla

10 casos `dev` con `smoke: true`, repetición 1. Pasa si: todas ejecutadas; cero `infra_error`; cero fallos críticos; al menos `smokeMinPassed` (9) aciertos. Con `judge-pending` no pasa.

Si fallan, se permite **una** corrida de confirmación con otro `runId`. Se muestran ambas. Pasa solo si la segunda cumple y los fallos de la primera no eran críticos. No hay tercera: se corrige.

Con 10 casos, un umbral de 88 % significa 9 aciertos: se escribe como entero. El smoke es una alarma, no una prueba del piso: 10/10 solo da un límite inferior de 0,72.

## 4. Recibo

```ts
// referencia: src/evals/receipt.ts
export interface SmokeReceipt {
  readonly format: 'alaira-smoke-receipt'
  readonly version: 1
  readonly createdAt: string
  readonly coreCommit: string
  readonly context: RunContext
  readonly variantKey: string
  readonly provider: string
  readonly model: string
  readonly passed: number
  readonly required: number
  readonly criticalFailures: number
  readonly infraErrors: number
  /** Digests of both runs when a confirmation was used. */
  readonly runs: readonly string[]
  readonly decision: 'pass' | 'fail'
  readonly digest: string
}
```

`digest` = `hashValue` sin ese campo. Verificar: esquema, digest, `decision` recalculada, `subjectDigest` actual, `suiteHash` y `policyHash` actuales, variante y perfil esperados, antigüedad ≤ 14 días, y que `policy` esté `approved`. Cada discrepancia tiene código propio. `coreCommit` es informativo: el commit cambia al confirmar el recibo, el sujeto no.

Los recibos van en `receipts/`, fuera del sujeto. No contienen textos, ids de casos ni explicaciones. No están firmados: evitan olvidos, no a un actor malicioso.

## 5. Comprobación local

`node scripts/pre-merge-check.mjs --base <ref> --receipt <archivo>`: ejecuta A; calcula rutas cambiadas con `git diff --name-only -z <ref>...HEAD`; si tocan el sujeto, exige recibo válido; si no, lo dice. Invocar procesos con arrays de argumentos, nunca una cadena de shell. No instala hooks.

## 6. CI (plantilla, no activa)

`docs/evals-producto/plantillas/check.yml`. Se copia a `.github/workflows/` solo tras OD-3.

- `pull_request` (nunca `pull_request_target`); `permissions: contents: read`.
- Node 24, matriz `ubuntu-latest` y `windows-latest`; acciones fijadas por SHA verificado al activarla.
- Trabajo `check`: `npm run check`.
- Trabajo `receipt`: historial completo; `pre-merge-check` contra la base.
- Protección de rama: ambos obligatorios. Sin esa configuración el flujo solo avisa.
- Un cambio del sujeto sin recibo, o con recibo `fail`, debe bloquear.
- Sin runner propio con GPU en un repositorio público. Un colaborador externo no puede ejecutar B; lo ejecuta el mantenedor tras revisar el cambio, porque el evaluador no es un sandbox.

## 7. Demostración

En una rama desechable, quitar del perfil la regla "si falta, responde `null`". Evidencia N1: con dobles, los casos `abstain` fallan y `pre-merge-check` devuelve 3. N3: lo mismo con modelo real. Puede que el modelo acierte sin la regla: entonces se registra como resultado negativo y se elige otra regresión plantada, sin simular el fallo.
