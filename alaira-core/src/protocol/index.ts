export type {
  ConditionGateQuery,
  ConditionGateReport,
  ExperimentalConditionConfig,
  ExperimentalConditionId,
  LineageScope,
  PartitionSizes,
  PreregistrationManifest,
  ResearchQuestionId,
} from './conditions.ts'
export {
  EXPERIMENTAL_CONDITIONS,
  conditionConfig,
  createC6ConditionConfig,
  defaultPreregistrationManifest,
  describeConditionGate,
  preregistrationManifestDigest,
} from './conditions.ts'

export type {
  AcceptanceSummary,
  CampaignPartition,
  CheckpointTaskOutcome,
  DriverTaskProfile,
  GateOutcomeRecord,
  GateReasonCode,
  HeldOutInflationInput,
  PartitionPassCounts,
  PartitionPassRates,
  PassRateReport,
} from './metrics.ts'
export {
  PARTITIONS,
  buildPassRateReport,
  countLateRegressions,
  crossDriverTransferMatrix,
  efficiencyEta,
  heldOutInflation,
  partitionPassRates,
  passRateDeltasVsH0,
  summarizeGateOutcomes,
} from './metrics.ts'

export type {
  BootstrapCiOptions,
  BootstrapConfidenceInterval,
  HolmAdjustmentResult,
  McNemarResult,
  PairedTaskOutcome,
} from './stats.ts'
export {
  exactMcNemarTest,
  holmBonferroniStepDown,
  pairedBootstrapConfidenceInterval,
  pairedTaskDifferences,
} from './stats.ts'

export type {
  ConsumedLineageExport,
  LineageExportCandidateRecord,
  LineageExportMarkRecord,
  LineageExportRecord,
  SyntheticPairedComparison,
  SyntheticPairedComparisonResult,
  SyntheticPairedStudyInput,
  SyntheticPairedStudyResult,
} from './lineage-export-analysis.ts'
export {
  SYNTHETIC_PIPELINE_LABEL,
  consumeSanitizedLineageJsonl,
  evaluateSyntheticPairedStudy,
} from './lineage-export-analysis.ts'
export type { ExecutionAmendment, ExecutionPlan, ExecutionRun, ModelPin } from './execution-plan.ts'
export { buildExecutionPlan } from './execution-plan.ts'
export type { StudyReceipt, TaskObservation } from './study-receipts.ts'
export { pairStudyReceipts, validateStudyReceipt } from './study-receipts.ts'
