/** Read-only task verification, with explicit opt-in isolation and durable CPU-run admission. */
export { TaskCatalog, loadTaskCatalog } from './catalog.ts'
export { check, normalizeArtifact } from './artifact.ts'
export { hashValue, isJsonValue, stableStringify } from './canonical.ts'
export { TaskSuiteError } from './error.ts'
export type { TaskSuiteErrorCode } from './error.ts'
export { DEFAULT_LIMITS, TASK_SUITE, parseTaskManifest } from './manifest.ts'
export { normalizeTaskPath } from './path.ts'
export { evaluateTask } from './runner.ts'
export { DockerEvaluationRunner,DockerEvaluationSession } from './isolation.ts'
export { NativeEvaluationSession } from './native-workspace.ts'
export type { EvaluationWorkspaceSession } from './evaluation-session.ts'
export { workContainerPath } from './path.ts'
export { createDockerUserlandExecutor } from '@alaira/core/tasks/userland-executor'
export { EvaluationRuns } from './runs.ts'
export { GitSnapshotter } from './git-snapshot.ts'
export { EvaluationFiles, fileTools, parseUserlandWriteIntent } from './evaluation-files.ts'
export { ModelEvaluationError, ModelTaskEvaluator } from './model-evaluation.ts'
export type { EvaluationUserlandTool, ModelEvaluateOptions, ModelEvaluationAuthority,ModelEvaluationResult } from './model-evaluation.ts'
export {
  DEFAULT_PARTITION_RATIOS,
  PartitionSuiteError,
  assertProposerPartitionBoundary,
  resolvePartitionTask,
  splitTaskCatalog,
} from './partitions.ts'
export type {
  PartitionName,
  PartitionSplitOptions,
  TaskPartitionRef,
  TaskPartitionSet,
  TaskPartitionSplit,
} from './partitions.ts'
export {
  CampaignEvaluator,
  CampaignEvaluationError,
  areCampaignsComparable,
  assertCampaignModelIdentityPinned,
  CampaignSuiteError,
  assertProposerSafePayload,
  driverFingerprint,
  driverVersionLabel,
  normalizeCampaignModelIdentity,
  resolveCampaignModelIdentity,
} from './campaign-evaluator.ts'
export type {
  CampaignEvaluatorOptions,
  CampaignComparisonIdentity,
  CampaignModelIdentity,
  CampaignExecutionCounts,
  CampaignEvaluationInterruption,
  CampaignKernelResult,
  CampaignPartitionKernelView,
  CampaignRoundMetrics,
  HeldInFailureTrace,
  PartitionMetricAggregate,
  PartitionMetricsSnapshot,
  ProposerCampaignView,
} from './campaign-evaluator.ts'
export { SealedCheckpointRunner, SealedCheckpointEvaluationError, SealedSuiteError, sealedTaskRefDigest } from './sealed-runner.ts'
export type {
  SealedCheckpointFailureReceipt,
  SealedCheckpointRegistration,
  SealedCheckpointRunnerOptions,
  SealedCheckpointResult,
  StoredSealedCheckpoint,
  StoredSealedCheckpointFailure,
} from './sealed-runner.ts'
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
export { CampaignEvidenceStore } from './campaign-evidence.ts'
export type { CampaignEvidenceKey, CampaignEvidenceRow } from './campaign-evidence.ts'
