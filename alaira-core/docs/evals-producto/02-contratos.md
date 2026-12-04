# 02 — Contratos

Este documento manda sobre nombres, tipos y capas. Los bloques TypeScript se comprobaron con `tsc` contra la base.

## 1. Archivos y capas

| Archivo | Capa en `architecture.json` | Paquete |
|---|---|---|
| `src/evals/types.ts` | domain | PE-1.1 |
| `src/evals/schemas.ts` | domain | PE-1.1 |
| `src/evals/stats.ts`, `floor.ts` | domain | PE-1.2 |
| `src/evals/cost.ts` | domain | PE-1.3 |
| `src/evals/classify.ts`, `pointer.ts` | domain | PE-1.4 |
| `src/evals/decide.ts`, `report.ts` | domain | PE-3.3 |
| `src/evals/diagnosis.ts` | domain | PE-3.4 |
| `src/evals/judge-prompt.ts` | domain | PE-4.1 |
| `src/evals/calibration.ts` | domain | PE-4.3 |
| `src/evals/receipt.ts`, `smoke.ts` | domain | PE-5.1 |
| `src/evals/drift.ts` | domain | PE-7.1 |
| `src/evals/batch-judge.ts` | domain | PE-6.1 |
| `src/evals/live-policy.ts` | domain | PE-7.2 |
| `src/evals/drift-store.ts` | adapter | PE-7.3 |
| `src/evals/ports.ts` | ports | PE-1.1 |
| `src/evals/runner.ts` | application | PE-3.2 |
| `src/evals/suite-loader.ts` | adapter | PE-2.1 |
| `src/evals/run-store.ts` | adapter | PE-3.1 |
| `src/evals/subject.ts` | adapter | PE-5.1 |
| `src/evals/live-inbox.ts` | adapter | PE-7.2 |
| `src/hosts/judge-loopback/*` | adapter (ya cubierto por `src/hosts/**`) | PE-4.2 |
| `src/launcher/eval-*.ts` | adapter (ya cubierto) | PE-3.3 |

Entradas para `architecture.json` (se agregan en PE-1.1): `"src/evals/*": "domain"`, `"src/evals/ports.ts": "ports"`, `"src/evals/runner.ts": "application"` y `"adapter"` para `suite-loader.ts`, `run-store.ts`, `subject.ts`, `live-inbox.ts` y `drift-store.ts`. El patrón más específico gana. No usar `--freeze`.

`src/evals/index.ts` **no** se crea: un barril que exporte adaptadores tomaría la capa más alta. `package.json` ya expone `./*`, así que `@alaira/core/evals/floor` funciona cuando existan sus declaraciones.

## 2. Tipos de dominio

```ts
// archivo: src/evals/types.ts
import type { ModelTokenCost } from '../tasks/ports.ts'
import type { TaskDefinition } from '../tasks/types.ts'

export const FAMILIES = Object.freeze(['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8'] as const)
export type Family = (typeof FAMILIES)[number]
export type CaseCategory = 'typical' | 'edge' | 'abstain'
export type EvalSplit = 'dev' | 'test'

export interface JudgeTarget {
  readonly rubricId: string
  /** RFC 6901 pointer into the JSON answer; absent means the whole text. */
  readonly pointer?: string
}

/** Sidecar `<name>.case.json`; the task itself stays in `<name>.task.json`. */
export interface ProductCaseMeta {
  readonly format: 'alaira-product-case'
  readonly formatVersion: 1
  readonly taskId: string
  readonly taskVersion: string
  readonly family: Family
  readonly category: CaseCategory
  readonly split: EvalSplit
  /** One failed repetition of a critical case rejects the variant. */
  readonly critical: boolean
  /** Member of the smoke subset; only allowed with split "dev". */
  readonly smoke: boolean
  /** Cases from one template share it and must share the split. */
  readonly groupId: string
  readonly origin: 'authored' | 'real-sanitized'
  readonly status: 'draft' | 'approved'
  readonly author: string
  /** Human reviewer; required when status is "approved" and different from author. */
  readonly reviewedBy?: string
  readonly judge?: JudgeTarget
}

export interface ProductCase {
  readonly meta: ProductCaseMeta
  readonly task: TaskDefinition
}

export interface Rubric {
  readonly id: string
  readonly version: number
  readonly text: string
}

export interface ProductSuite {
  readonly cases: readonly ProductCase[]
  readonly rubrics: readonly Rubric[]
  readonly policy: FloorPolicy
  /** hashValue over ordered manifest hashes, metadata and rubrics (policy excluded). */
  readonly suiteHash: string
  readonly policyHash: string
}

export interface Floor {
  readonly floor: number
  readonly mode: 'point' | 'lower'
}

export interface FamilyFloor extends Floor {
  readonly family: Family
}

export interface FloorPolicy {
  readonly version: 1
  readonly status: 'draft' | 'approved'
  readonly approvedBy?: string
  readonly repetitions: number
  readonly total: Floor
  readonly families: readonly FamilyFloor[]
  readonly maxUnknownRate: number
  /** Minimum passed cases in the smoke subset. */
  readonly smokeMinPassed: number
}

export type Pricing =
  | { readonly kind: 'api', readonly currency: string, readonly inputPerMTok: number, readonly outputPerMTok: number, readonly asOf: string, readonly source: string }
  | { readonly kind: 'local', readonly currency?: string, readonly perHour?: number }

export interface Variant {
  readonly key: string
  readonly provider: string
  readonly model: string
  readonly maxTokens?: number
  readonly pricing: Pricing
}

export type ExecutionOutcome = 'pass' | 'fail' | 'unknown' | 'infra_error'

export interface JudgeVerdict {
  readonly verdict: 'correct' | 'incorrect' | 'unknown'
  readonly explanation: string
}

export interface ExecutionKey {
  readonly runId: string
  readonly variantKey: string
  readonly taskId: string
  readonly taskVersion: string
  /** 1-based. */
  readonly repetition: number
}

export interface ExecutionRecord {
  readonly key: ExecutionKey
  readonly outcome: ExecutionOutcome
  /** Stable code from doc 03 §2, never model text. */
  readonly reason: string
  readonly failedChecks: readonly string[]
  readonly wallMs: number
  readonly cost: ModelTokenCost
  readonly usage?: { readonly inputTokens: number, readonly outputTokens: number }
  readonly billedUsd?: number
  readonly artifactHash?: string
  readonly judge?: JudgeVerdict
  readonly judgeCost?: ModelTokenCost
  readonly judgeBilledUsd?: number
  readonly judgeBillingComplete?: boolean
  /** Attempts abandoned by a crash; greater than 0 makes the run cost incomplete. */
  readonly abandonedAttempts: number
}

export interface Interval {
  readonly lower: number
  readonly upper: number
}

export interface GroupScore {
  readonly cases: number
  readonly executions: number
  /** Mean over cases of each case's pass fraction. */
  readonly rate: number
  readonly interval: Interval
}

export type CostUnit = 'seconds' | string

export interface CostSummary {
  readonly unit: CostUnit
  readonly total: number
  readonly completed: number
  /** Null when cost is incomplete or nothing completed. */
  readonly perCompleted: number | null
  readonly complete: boolean
  readonly basis?: 'reported' | 'estimated' | 'mixed'
}

export type DecisionStatus = 'eligible' | 'provisional' | 'rejected' | 'incomplete'

export interface VariantReport {
  readonly variantKey: string
  readonly split: EvalSplit
  readonly total: GroupScore
  readonly families: readonly (GroupScore & { readonly family: Family })[]
  readonly unknownRate: number
  readonly unstableCases: readonly string[]
  readonly criticalFailures: readonly string[]
  readonly infraErrors: number
  readonly missingExecutions: number
  readonly cost: CostSummary
  readonly meanWallMs: number
  readonly status: DecisionStatus
  readonly reasons: readonly string[]
}

export interface Selection {
  readonly status: 'selected' | 'none' | 'incomparable'
  readonly variantKey?: string
  readonly reasons: readonly string[]
}

export interface RunContext {
  readonly runId: string
  readonly suiteHash: string
  readonly policyHash: string
  readonly subjectDigest: string
  readonly profileDigest: string
  readonly evaluatorFingerprint: string
  readonly hostDigest: string
  readonly judgeFingerprint?: string
  readonly judgeCalibrated: boolean
}
```

## 3. Puertos

```ts
// archivo: src/evals/ports.ts
import type { CandidateArtifact } from '../tasks/types.ts'
import type { ModelTokenCost, EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluatorPort, TaskEvaluationResultPort } from '../tasks/ports.ts'
import type { ExecutionKey, ExecutionRecord, JudgeVerdict } from './types.ts'

export interface ProductEvaluateOptions {
  readonly patches?: readonly string[]
  /** Host-only copy of the output, delivered once before verification. */
  readonly onArtifact?: (artifact: CandidateArtifact) => void
}

export interface ProductEvaluator extends TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, ProductEvaluateOptions> {
  evaluate(...args: Parameters<TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, ProductEvaluateOptions>['evaluate']>):
    Promise<TaskEvaluationResultPort & { readonly billedUsd?: number }>
}
export type ProductAuthority = EvaluationAuthorityPort

export interface JudgeRequest {
  readonly input: string
  readonly answer: string
  readonly rubric: string
  /** JSON pointer when answer is an extracted field; absent means the whole answer. */
  readonly field?: string
}

type JudgeBilling = { readonly billedUsd?: number, readonly billingComplete?: boolean }
export type JudgeReply = JudgeBilling & (
  | { readonly status: 'ok', readonly verdict: JudgeVerdict, readonly cost: ModelTokenCost }
  | { readonly status: 'failed', readonly reason: 'truncated' | 'invalid-output' | 'transport', readonly cost: ModelTokenCost }
)

export interface JudgePort {
  /** Digest of provider, model, prompt version and generation settings. */
  fingerprint(): string
  /** "provider/model", compared with the variant to prevent self-judging. */
  readonly identity: string
  judge(request: JudgeRequest, signal: AbortSignal): Promise<JudgeReply>
}

export interface EvalRunStore {
  /** Binds the run id to one context digest; a different digest throws. */
  openRun(runId: string, contextDigest: string): void
  /** Reserves before model work. Marks an older unsettled attempt abandoned and returns how many there are. */
  reserve(key: ExecutionKey): { readonly abandonedAttempts: number }
  /** Settles the open reservation exactly once. */
  settle(record: ExecutionRecord): void
  /** Resolves a pending judgement or retries its infrastructure failure without losing observed cost. */
  resolveJudgement(record: ExecutionRecord): void
  /** Reopens an evaluator infra_error; judge failures use resolveJudgement to preserve their evidence. */
  reopen(key: ExecutionKey): void
  get(key: ExecutionKey): ExecutionRecord | null
  list(runId: string): readonly ExecutionRecord[]
  /** Records a query of the test split; returns the number so far for this suite. */
  countTestQuery(suiteHash: string, runId: string): number
  close(): void
}

/** Host-only text output, kept outside reports and events. */
export interface ArtifactStore {
  put(hash: string, artifact: CandidateArtifact): void
  get(hash: string): CandidateArtifact | null
}

export interface LiveSample {
  readonly sampleId: string
  readonly at: string
  readonly input: string
  readonly output: string
  readonly variantKey: string
  readonly profileDigest: string
  readonly consent: true
}

export interface LiveSampleSource {
  list(fromInclusive: string, toExclusive: string): Promise<readonly LiveSample[]>
}
```

## 4. Funciones públicas

| Función | Firma | Reglas |
|---|---|---|
| `wilsonInterval` | `(rate, cases, z = 1.959963984540054) => Interval` | 03 §3 |
| `requiredFloor` | `(tasksPerWeek, absorbableErrors) => number` | 03 §1 |
| `isFloorAttainable` | `(floor: Floor, cases) => boolean` | 03 §4 |
| `meetsFloor` | `(score: GroupScore, floor: Floor) => boolean` | 03 §4 |
| `summarizeCost` | `(records, plannedExecutions, pricing) => CostSummary` | 03 §5 |
| `classifyResult` | `(result: TaskResult) => { outcome, reason }` | 03 §2 |
| `classifyError` | `(error: unknown) => { outcome, reason }` | 03 §2 |
| `readPointer` | `(value: unknown, pointer: string) => unknown` | RFC 6901; ausente ⇒ `undefined` |
| `scoreGroup` | `(records, planned: readonly { caseKey, repetitions }[]) => GroupScore` | 03 §3 |
| `decideVariant` | `(suite, split, variant, records, context) => VariantReport` | 03 §6 |
| `selectVariant` | `(reports) => Selection` | 03 §6 |
| `runProductEval` | `(deps, plan) => Promise<readonly ExecutionRecord[]>` | 06 §2 |

`caseKey` es `taskId@taskVersion`. Todas menos `runProductEval` son puras y devuelven objetos congelados.

## 5. Esquemas de entrada

Usar `s` de `src/schema.ts`. `s.strictObject` rechaza claves desconocidas. No hay `s.union` ni `s.boolean`: para booleanos, `s.custom((v): v is boolean => typeof v === 'boolean')`; para uniones, `s.discriminatedUnion('kind', ['api','local'], [...])`. Los opcionales usan `.optional()` y se **omiten** (el compilador usa `exactOptionalPropertyTypes`): nunca `undefined` explícito. Las funciones `parseCaseMeta`, `parsePolicy` y `parseVariant` lanzan `SchemaError`.

Validaciones que el esquema no expresa, en `suite-loader.ts`: 04 §5.

## 6. Código compartido que se reutiliza

`hashValue` y `stableStringify` (`tasks/canonical.ts`), `deepFreeze` (`util.ts`), `parseTaskManifest` (`tasks/manifest.ts`), `loadTaskCatalog` (`tasks/catalog.ts`, adaptador), `evaluateTask` (`tasks/runner.ts`, para probar casos sin modelo), `Clock`/`steppingClock` (`stores/clock.ts`), `SYSTEM_CLOCK`, `acquireGpuLock` (`launcher/gpu-lock.ts`), `writeProfilePatch` (`hosts/dsh-sdk/profile-patch.ts`), `pairedBootstrapConfidenceInterval` y `exactMcNemarTest` (`protocol/stats.ts`). No reimplementar.
