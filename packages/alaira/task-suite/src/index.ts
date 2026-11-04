/** Deterministic task catalog and read-only verifiers over explicit, caller-supplied artifacts. */
export { TaskCatalog, loadTaskCatalog } from './catalog.ts'
export { check, normalizeArtifact } from './artifact.ts'
export { hashValue, isJsonValue, stableStringify } from './canonical.ts'
export { TaskSuiteError } from './error.ts'
export type { TaskSuiteErrorCode } from './error.ts'
export { DEFAULT_LIMITS, TASK_SUITE, parseTaskManifest } from './manifest.ts'
export { normalizeTaskPath } from './path.ts'
export { evaluateTask } from './runner.ts'
export { verify } from './verifiers.ts'
export type {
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
