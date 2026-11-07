/** Read-only task verification, with explicit opt-in isolation and durable CPU-run admission. */
export { TaskCatalog, loadTaskCatalog } from './catalog.ts'
export { check, normalizeArtifact } from './artifact.ts'
export { hashValue, isJsonValue, stableStringify } from './canonical.ts'
export { TaskSuiteError } from './error.ts'
export type { TaskSuiteErrorCode } from './error.ts'
export { DEFAULT_LIMITS, TASK_SUITE, parseTaskManifest } from './manifest.ts'
export { normalizeTaskPath } from './path.ts'
export { evaluateTask } from './runner.ts'
export { DockerEvaluationRunner } from './isolation.ts'
export { EvaluationRuns } from './runs.ts'
export { ModelTaskEvaluator } from './model-evaluation.ts'
export type { ModelEvaluationAuthority,ModelEvaluationResult } from './model-evaluation.ts'
export { verify } from './verifiers.ts'
export type {
  IsolationConfig,
  IsolatedResult,
  EvaluationRun,
  CandidateArtifact,
  CandidateGitArtifact,
  CheckStatus,
  ExactTextVerifier,
  ExpectedFile,
  FileSetVerifier,
  GitDiffExpectation,
  GitSnapshotVerifier,
  JsonPrimitive,
  JsonSubsetVerifier,
  JsonValue,
  TaskCheck,
  TaskDefinition,
  TaskInput,
  TaskLimits,
  TaskManifest,
  TaskMetric,
  TaskModality,
  TaskResult,
  TaskStatus,
  TextChecksVerifier,
  UnsupportedVerifier,
  VerifierSpec,
} from './types.ts'
